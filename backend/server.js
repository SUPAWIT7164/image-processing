const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

// Set default timezone to Asia/Bangkok (UTC+7)
process.env.TZ = 'Asia/Bangkok';
console.log('[Server] Timezone set to:', process.env.TZ);

// ====== Global crash protection ======
process.on('uncaughtException', (err) => {
    console.error('[Server] ⚠️ Uncaught Exception:', err.message);
    console.error('[Server] Stack:', err.stack);
    // ★ Don't exit — keep server alive (แต่ log error)
    // ใน production อาจต้อง restart process
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('[Server] ⚠️ Unhandled Rejection:', reason);
    if (reason instanceof Error) {
        console.error('[Server] Rejection Stack:', reason.stack);
    }
    // ★ Don't exit — keep server alive
});

// ★ เพิ่ม SIGTERM/SIGINT handler เพื่อ graceful shutdown
process.on('SIGTERM', () => {
    console.log('[Server] SIGTERM received — shutting down gracefully');
    server.close(() => {
        console.log('[Server] Server closed');
        process.exit(0);
    });
});

process.on('SIGINT', () => {
    console.log('[Server] SIGINT received — shutting down gracefully');
    server.close(() => {
        console.log('[Server] Server closed');
        process.exit(0);
    });
});

const app = express();

// Trust proxy (เมื่อรัน behind IIS / reverse proxy)
app.set('trust proxy', 1);

// Middleware
app.use(cors({
    origin: function (origin, callback) {
        if (!origin) return callback(null, true);
        // Allow all origins in development
        callback(null, true);
    },
    credentials: true
}));

// Set charset for all responses to support Thai characters
app.use((req, res, next) => {
    res.charset = 'utf-8';
    if (!res.getHeader('Content-Type')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    next();
});

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Static files for snapshots
app.use('/snapshots', express.static(path.join(__dirname, 'storage/snapshots'), {
    setHeaders: (res, filePath) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'public, max-age=60');
    }
}));

// Static files for results
app.use('/results', express.static(path.join(__dirname, 'storage/results'), {
    setHeaders: (res, filePath) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'public, max-age=60');
    }
}));

// Static files for annotated images (วงกลมรอบหัว)
app.use('/annotated', express.static(path.join(__dirname, 'storage/annotated'), {
    setHeaders: (res, filePath) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'public, max-age=60');
    }
}));

// Static files for records (ภาพที่บันทึกแล้ว)
app.use('/records', express.static(path.join(__dirname, 'storage/records'), {
    setHeaders: (res, filePath) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'public, max-age=3600'); // Cache 1 hour for records
    }
}));

// --- Health/ping endpoints ---
app.get('/api/ping', (req, res) => res.status(200).json({ status: 'OK', message: 'pong' }));
app.get('/ping', (req, res) => res.status(200).json({ status: 'OK', message: 'pong' }));
app.get('/api/health', (req, res) => {
    res.status(200).json({
        status: 'OK',
        message: 'Image Processing Server is running',
        timestamp: new Date().toISOString()
    });
});
app.get('/health', (req, res) => {
    res.status(200).json({
        status: 'OK',
        message: 'Image Processing Server is running',
        timestamp: new Date().toISOString()
    });
});

// Import Routes (try/catch so one failing module does not prevent server start)
const routeLoad = (name, fn) => {
    try {
        return fn();
    } catch (err) {
        console.error('[Server] Failed to load route:', name, err.message);
        return null;
    }
};

const cameraRoutes = routeLoad('cameraRoutes', () => require('./modules/camera/camera.routes'));
const snapshotWorker = routeLoad('snapshotWorker', () => require('./modules/camera/snapshot.worker'));

// Use Routes (under /api for direct run and for proxies)
if (cameraRoutes) app.use('/api/camera', cameraRoutes);

// When behind IIS Application "api", path is relative
if (cameraRoutes) app.use('/camera', cameraRoutes);

// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Error:', err.message);
    console.error('Stack:', err.stack);

    if (err.code === 'ETIMEDOUT' || err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
        return res.status(503).json({
            success: false,
            message: 'ไม่สามารถเชื่อมต่อได้ กรุณาลองใหม่อีกครั้ง',
            error: process.env.NODE_ENV === 'development' ? err.message : undefined
        });
    }

    res.status(err.status || 500).json({
        success: false,
        message: err.message || 'Internal Server Error',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
});

// 404 handler
app.use((req, res) => {
    res.status(404).json({ success: false, message: 'Route not found' });
});

// รองรับทั้งการรันตรง (port 5000) และภายใต้ IIS/iisnode (process.env.PORT)
const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
    console.log('='.repeat(50));
    console.log(`Server is running on port ${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`API URL: http://localhost:${PORT}/api`);
    console.log(`Health Check: http://localhost:${PORT}/api/health`);
    console.log('='.repeat(50));

    // Auto-start counting loop
    if (process.env.AUTO_START_LOOP === 'true' && snapshotWorker) {
        const intervalMinutes = parseInt(process.env.DEFAULT_INTERVAL_MINUTES) || 2;
        console.log(`[Server] AUTO_START_LOOP enabled — starting loop every ${intervalMinutes} minute(s)`);
        setTimeout(() => {
            try {
                const result = snapshotWorker.startLoop(intervalMinutes);
                console.log(`[Server] Auto-start result:`, result.message);
            } catch (err) {
                console.error('[Server] Auto-start loop failed:', err.message);
            }
        }, 3000);
    }
});

// ====== Server timeout & keep-alive settings ======
// AI processing (multi-scale COCO-SSD) can take 30-90 seconds
server.timeout = 120000;         // 120s — max time for any request
server.keepAliveTimeout = 65000; // 65s — keep connection open
server.headersTimeout = 120000;  // 120s — wait for headers

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`Port ${PORT} is already in use.`);
        process.exit(1);
    } else {
        console.error('[Server] Server error:', err.message);
    }
});

module.exports = app;

