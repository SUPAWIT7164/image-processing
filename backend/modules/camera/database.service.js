/**
 * Database Service
 * บันทึกข้อมูล image processing ลง SQL Server database
 */

require('dotenv').config();
const sql = require('mssql');
const path = require('path');

// Database configuration
const dbConfig = {
    server: process.env.DB_HOST || '10.3.2.10',
    port: parseInt(process.env.DB_PORT) || 1433,
    database: process.env.DB_NAME || 'smart_room_booking',
    user: process.env.DB_USER || 'devadmin',
    password: process.env.DB_PASSWORD || '',
    options: {
        encrypt: false,
        trustServerCertificate: true,
        enableArithAbort: true,
    },
    pool: {
        max: 10,
        min: 0,
        idleTimeoutMillis: 30000,
    },
};

// Connection pool (singleton)
let pool = null;

/**
 * Get or create database connection pool
 */
async function getPool() {
    if (!pool) {
        try {
            pool = await sql.connect(dbConfig);
            console.log('[DatabaseService] Connected to database');
        } catch (err) {
            console.error('[DatabaseService] Connection failed:', err.message);
            throw err;
        }
    }
    return pool;
}

/**
 * บันทึก log การประมวลผลภาพ
 * 
 * @param {Object} data - ข้อมูล log
 * @param {string} data.cameraId - ID กล้อง (cam1, cam2, etc.)
 * @param {string} data.snapshotFilename - ชื่อไฟล์ snapshot
 * @param {string} data.snapshotPath - path ไฟล์ snapshot
 * @param {string} data.annotatedFilename - ชื่อไฟล์ annotated (optional)
 * @param {string} data.annotatedPath - path ไฟล์ annotated (optional)
 * @param {number} data.peopleCount - จำนวนคน
 * @param {number} data.facesCount - จำนวนใบหน้า
 * @param {number} data.confidence - confidence score
 * @param {number} data.processingTimeMs - เวลาประมวลผล (ms)
 * @param {number} data.imageWidth - ความกว้างภาพ
 * @param {number} data.imageHeight - ความสูงภาพ
 * @param {number} data.imageSizeBytes - ขนาดไฟล์ (bytes)
 * @param {Object} data.detectionDetails - รายละเอียด detections (JSON)
 * @param {string} data.status - success, error, processing
 * @param {string} data.errorMessage - ข้อความ error (optional)
 * @returns {Promise<number>} - log_id ที่สร้าง
 */
async function saveProcessingLog(data) {
    try {
        const dbPool = await getPool();

        const request = dbPool.request();
        
        // Insert main log
        const result = await request
            .input('camera_id', sql.VarChar(50), data.cameraId || 'cam1')
            .input('snapshot_filename', sql.NVarChar(255), data.snapshotFilename)
            .input('snapshot_path', sql.NVarChar(500), data.snapshotPath || null)
            .input('annotated_filename', sql.NVarChar(255), data.annotatedFilename || null)
            .input('annotated_path', sql.NVarChar(500), data.annotatedPath || null)
            .input('people_count', sql.Int, data.peopleCount || 0)
            .input('faces_count', sql.Int, data.facesCount || 0)
            .input('confidence', sql.Decimal(5, 2), data.confidence || null)
            .input('ai_model', sql.NVarChar(100), data.aiModel || 'coco-ssd-mobilenet_v2')
            .input('processing_time_ms', sql.Int, data.processingTimeMs || null)
            .input('image_width', sql.Int, data.imageWidth || null)
            .input('image_height', sql.Int, data.imageHeight || null)
            .input('image_size_bytes', sql.BigInt, data.imageSizeBytes || null)
            .input('detection_details', sql.NVarChar(sql.MAX), data.detectionDetails ? JSON.stringify(data.detectionDetails) : null)
            .input('status', sql.VarChar(20), data.status || 'success')
            .input('error_message', sql.NVarChar(sql.MAX), data.errorMessage || null)
            .query(`
                INSERT INTO image_processing_logs (
                    camera_id, snapshot_filename, snapshot_path,
                    annotated_filename, annotated_path,
                    people_count, faces_count, confidence,
                    ai_model, processing_time_ms,
                    image_width, image_height, image_size_bytes,
                    detection_details, status, error_message
                )
                OUTPUT INSERTED.id
                VALUES (
                    @camera_id, @snapshot_filename, @snapshot_path,
                    @annotated_filename, @annotated_path,
                    @people_count, @faces_count, @confidence,
                    @ai_model, @processing_time_ms,
                    @image_width, @image_height, @image_size_bytes,
                    @detection_details, @status, @error_message
                )
            `);

        const logId = result.recordset[0].id;
        console.log(`[DatabaseService] Log saved: ID=${logId}, people=${data.peopleCount}`);

        // Save individual detections if provided
        if (data.detections && Array.isArray(data.detections) && data.detections.length > 0) {
            await saveDetections(logId, data.detections);
        }

        return logId;

    } catch (err) {
        console.error('[DatabaseService] Failed to save log:', err.message);
        throw err;
    }
}

/**
 * บันทึกรายละเอียดแต่ละคนที่ detect ได้
 * 
 * @param {number} logId - ID จาก image_processing_logs
 * @param {Array} detections - Array of detection objects
 */
async function saveDetections(logId, detections) {
    try {
        const dbPool = await getPool();

        // Use individual INSERT statements (more reliable than bulk insert for Decimal types)
        for (let i = 0; i < detections.length; i++) {
            const det = detections[i];
            const bbox = det.bbox || det.normBbox || {};
            const headX = bbox.x + (bbox.width / 2);
            const headY = bbox.y + (bbox.height * 0.12); // หัวอยู่ที่ 12% จากด้านบน
            const headRadius = bbox.width * 0.30; // รัศมี = 30% ของ bbox width

            const request = dbPool.request();
            await request
                .input('log_id', sql.BigInt, logId)
                .input('person_index', sql.Int, det.index !== undefined ? det.index : i)
                .input('confidence', sql.Decimal(5, 2), det.confidence || det.score || 0)
                .input('bbox_x', sql.Decimal(10, 6), bbox.x || 0)
                .input('bbox_y', sql.Decimal(10, 6), bbox.y || 0)
                .input('bbox_width', sql.Decimal(10, 6), bbox.width || 0)
                .input('bbox_height', sql.Decimal(10, 6), bbox.height || 0)
                .input('head_center_x', sql.Decimal(10, 6), headX || null)
                .input('head_center_y', sql.Decimal(10, 6), headY || null)
                .input('head_radius', sql.Decimal(10, 6), headRadius || null)
                .input('detected_at_scale', sql.Int, det.detectedAtScale || det.scale || null)
                .query(`
                    INSERT INTO image_processing_detections (
                        log_id, person_index, confidence,
                        bbox_x, bbox_y, bbox_width, bbox_height,
                        head_center_x, head_center_y, head_radius,
                        detected_at_scale
                    )
                    VALUES (
                        @log_id, @person_index, @confidence,
                        @bbox_x, @bbox_y, @bbox_width, @bbox_height,
                        @head_center_x, @head_center_y, @head_radius,
                        @detected_at_scale
                    )
                `);
        }

        console.log(`[DatabaseService] Saved ${detections.length} detections for log_id=${logId}`);

    } catch (err) {
        console.error('[DatabaseService] Failed to save detections:', err.message);
        // Don't throw - detections are optional
    }
}

/**
 * ดึง logs ล่าสุด
 * 
 * @param {number} limit - จำนวน records
 * @param {string} cameraId - filter by camera (optional)
 * @returns {Promise<Array>}
 */
async function getLatestLogs(limit = 50, cameraId = null) {
    try {
        const dbPool = await getPool();
        const request = dbPool.request();

        let query = `
            SELECT TOP (@limit) *
            FROM image_processing_logs
            WHERE 1=1
        `;

        if (cameraId) {
            query += ` AND camera_id = @camera_id`;
            request.input('camera_id', sql.VarChar(50), cameraId);
        }

        query += ` ORDER BY created_at DESC`;

        request.input('limit', sql.Int, limit);
        const result = await request.query(query);

        return result.recordset;

    } catch (err) {
        console.error('[DatabaseService] Failed to get logs:', err.message);
        throw err;
    }
}

/**
 * ดึงสถิติรายวัน
 * 
 * @param {Date} date - วันที่
 * @param {string} cameraId - filter by camera (optional)
 * @returns {Promise<Object>}
 */
async function getDailyStatistics(date, cameraId = null) {
    try {
        const dbPool = await getPool();
        const request = dbPool.request();

        let query = `
            SELECT 
                COUNT(*) AS total_captures,
                SUM(people_count) AS total_people,
                AVG(CAST(people_count AS FLOAT)) AS avg_people,
                MAX(people_count) AS max_people,
                MIN(people_count) AS min_people,
                AVG(confidence) AS avg_confidence,
                AVG(CAST(processing_time_ms AS FLOAT)) AS avg_processing_time
            FROM image_processing_logs
            WHERE CAST(created_at AS DATE) = @date
                AND status = 'success'
        `;

        if (cameraId) {
            query += ` AND camera_id = @camera_id`;
            request.input('camera_id', sql.VarChar(50), cameraId);
        }

        request.input('date', sql.Date, date);
        const result = await request.query(query);

        return result.recordset[0] || null;

    } catch (err) {
        console.error('[DatabaseService] Failed to get statistics:', err.message);
        throw err;
    }
}

/**
 * Close database connection
 */
async function close() {
    if (pool) {
        await pool.close();
        pool = null;
        console.log('[DatabaseService] Connection closed');
    }
}

module.exports = {
    saveProcessingLog,
    saveDetections,
    getLatestLogs,
    getDailyStatistics,
    close,
    getPool,
};

