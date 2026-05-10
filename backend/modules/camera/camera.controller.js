/**
 * Camera Controller
 * API endpoints สำหรับ IP Camera Snapshot & Image Processing
 * 
 * Endpoints:
 *   POST /api/camera/start     — เริ่ม loop อัตโนมัติ
 *   POST /api/camera/stop      — หยุด loop อัตโนมัติ
 *   POST /api/camera/interval  — เปลี่ยน interval
 *   GET  /api/camera/latest    — ดูภาพ + ผลลัพธ์ล่าสุด
 *   GET  /api/camera/status    — ดูสถานะ loop
 *   GET  /api/camera/logs      — ดูประวัติ capture
 *   POST /api/camera/capture   — ถ่ายภาพทันที + AI processing
 */

const snapshotWorker = require('./snapshot.worker');
const cameraService = require('./camera.service');

class CameraController {

    /**
     * POST /api/camera/start
     * เริ่ม loop อัตโนมัติ
     * Body: { interval: 1-5 } (หน่วยนาที, default 2)
     */
    startLoop(req, res) {
        try {
            const { interval } = req.body || {};
            console.log(`[Camera] POST /api/camera/start — interval: ${interval}`);

            const minutes = parseInt(interval) || 2;
            if (minutes < 1 || minutes > 5) {
                return res.status(400).json({
                    success: false,
                    message: 'กรุณาระบุ interval ระหว่าง 1–5 นาที',
                });
            }

            const result = snapshotWorker.startLoop(minutes);
            return res.json(result);
        } catch (error) {
            console.error('[Camera] startLoop error:', error.message);
            return res.status(500).json({
                success: false,
                message: 'เกิดข้อผิดพลาดในการเริ่ม loop',
                error: error.message,
            });
        }
    }

    /**
     * POST /api/camera/stop
     * หยุด loop อัตโนมัติ
     */
    stopLoop(req, res) {
        try {
            console.log('[Camera] POST /api/camera/stop');
            const result = snapshotWorker.stopLoop();
            return res.json(result);
        } catch (error) {
            console.error('[Camera] stopLoop error:', error.message);
            return res.status(500).json({
                success: false,
                message: 'เกิดข้อผิดพลาดในการหยุด loop',
                error: error.message,
            });
        }
    }

    /**
     * POST /api/camera/interval
     * เปลี่ยน interval
     * Body: { interval: 1-5 } (หน่วยนาที)
     */
    setInterval(req, res) {
        try {
            const { interval } = req.body || {};
            console.log(`[Camera] POST /api/camera/interval — ${interval} minutes`);

            const minutes = parseInt(interval) || 2;
            if (minutes < 1 || minutes > 5) {
                return res.status(400).json({
                    success: false,
                    message: 'กรุณาระบุ interval ระหว่าง 1–5 นาที',
                });
            }

            const result = snapshotWorker.setInterval(minutes);
            return res.json(result);
        } catch (error) {
            console.error('[Camera] setInterval error:', error.message);
            return res.status(500).json({
                success: false,
                message: 'เกิดข้อผิดพลาดในการอัปเดต interval',
                error: error.message,
            });
        }
    }

    /**
     * GET /api/camera/latest
     * ดูภาพ + ผลลัพธ์ล่าสุด
     */
    async getLatest(req, res) {
        try {
            const [snapshot, result] = await Promise.all([
                cameraService.getLatestSnapshot(),
                cameraService.getLatestResult(),
            ]);

            return res.json({
                success: true,
                data: {
                    snapshot,
                    result,
                    status: snapshotWorker.getStatus(),
                },
            });
        } catch (error) {
            console.error('[Camera] getLatest error:', error.message);
            return res.status(500).json({
                success: false,
                message: 'เกิดข้อผิดพลาดในการดึงข้อมูลล่าสุด',
                error: error.message,
            });
        }
    }

    /**
     * GET /api/camera/status
     * ดูสถานะ loop
     */
    getStatus(req, res) {
        try {
            const status = snapshotWorker.getStatus();
            return res.json({
                success: true,
                data: status,
            });
        } catch (error) {
            console.error('[Camera] getStatus error:', error.message);
            return res.status(500).json({
                success: false,
                message: 'เกิดข้อผิดพลาดในการดึงสถานะ',
                error: error.message,
            });
        }
    }

    /**
     * GET /api/camera/logs
     * ดูประวัติ capture
     * Query: ?limit=50
     */
    getLogs(req, res) {
        try {
            const limit = parseInt(req.query.limit) || 50;
            const logs = snapshotWorker.getLogs(limit);
            return res.json({
                success: true,
                data: logs,
                total: logs.length,
            });
        } catch (error) {
            console.error('[Camera] getLogs error:', error.message);
            return res.status(500).json({
                success: false,
                message: 'เกิดข้อผิดพลาดในการดึง logs',
                error: error.message,
            });
        }
    }

    /**
     * POST /api/camera/capture
     * ถ่ายภาพทันที + AI processing (manual trigger)
     * Note: AI processing อาจใช้เวลา 30-90 วินาที — ตั้ง timeout สูง
     */
    async captureNow(req, res) {
        // ★ Set timeout ก่อนเริ่ม async operation
        req.setTimeout(120000);
        res.setTimeout(120000);

        // ★ Wrap ใน try-catch ที่ครอบคลุมเพื่อป้องกัน server crash
        try {
            console.log('[Camera] POST /api/camera/capture — capture now');
            
            // ★ Wrap captureNow ใน timeout protection
            const result = await Promise.race([
                snapshotWorker.captureNow(),
                new Promise((_, reject) => 
                    setTimeout(() => reject(new Error('Capture timeout (120s)')), 120000)
                ),
            ]);

            if (!result) {
                return res.status(429).json({
                    success: false,
                    message: 'กำลังประมวลผลอยู่ — กรุณารอสักครู่แล้วลองใหม่',
                });
            }

            if (!result.success) {
                return res.status(500).json({
                    success: false,
                    message: 'ไม่สามารถดึงภาพจากกล้องได้',
                    error: result.error,
                    timestamp: result.timestamp,
                });
            }

            return res.json({
                success: true,
                message: `ดึงภาพสำเร็จ — ตรวจพบ ${result.aiResult?.people || 0} คน`,
                data: result,
            });
        } catch (error) {
            // ★ Log full error stack เพื่อ debug
            console.error('[Camera] captureNow error:', error.message);
            console.error('[Camera] captureNow stack:', error.stack);
            
            // ★ Return error response แทนการ crash
            return res.status(500).json({
                success: false,
                message: 'เกิดข้อผิดพลาดในการดึงภาพ',
                error: error.message || 'Unknown error',
            });
        }
    }
}

module.exports = new CameraController();

