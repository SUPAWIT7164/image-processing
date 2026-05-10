/**
 * Camera Service
 * - login กล้อง IP Camera (Digest Auth)
 * - fetch snapshot (ภาพนิ่ง)
 * - save jpg ลง storage
 * 
 * รองรับ retry 3 ครั้ง + timeout 5 วินาที
 */

const fs = require('fs').promises;
const path = require('path');
require('dotenv').config();

// Digest Auth client
let DigestClient = null;
try {
    const m = require('digest-fetch');
    DigestClient = typeof m === 'function' ? m : (m && (m.default || m.DigestClient || m));
} catch (e) {
    console.warn('[CameraService] digest-fetch not available:', e.message);
}

// Configuration from .env
const config = {
    baseUrl: process.env.CAMERA_BASE_URL || 'http://192.168.24.1',
    username: process.env.CAMERA_USERNAME || 'admin',
    password: process.env.CAMERA_PASSWORD || 'L@nnac0m',
    snapshotEndpoint: process.env.CAMERA_SNAPSHOT_ENDPOINT || '/ISAPI/Streaming/channels/101/picture',
    timeoutMs: parseInt(process.env.CAMERA_TIMEOUT_MS) || 5000,
    maxRetries: parseInt(process.env.CAMERA_MAX_RETRIES) || 3,
};

const SNAPSHOTS_DIR = path.join(__dirname, '../../storage/snapshots');
const RESULTS_DIR = path.join(__dirname, '../../storage/results');
const ANNOTATED_DIR = path.join(__dirname, '../../storage/annotated');

// Digest Auth Client instance
let digestClient = null;

/**
 * สร้าง / เรียก DigestAuth client
 */
function getDigestClient() {
    if (!digestClient && DigestClient && typeof DigestClient === 'function') {
        try {
            digestClient = new DigestClient(config.username, config.password);
            console.log('[CameraService] DigestAuth client initialized');
        } catch (e) {
            console.error('[CameraService] Failed to create DigestAuth client:', e.message);
        }
    }
    return digestClient;
}

/**
 * สร้าง timestamp string สำหรับชื่อไฟล์
 * Format: YYYYMMDD_HHmmss
 */
function getTimestamp() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

/**
 * สร้าง datetime string สำหรับ JSON result
 * Format: YYYY-MM-DD HH:mm:ss
 */
function getDateTimeString() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

/**
 * ดึง snapshot จากกล้อง IP Camera (Digest Auth)
 * - retry ได้สูงสุด 3 ครั้ง
 * - timeout 5 วินาที
 * @returns {Promise<Buffer>} Image buffer (JPEG)
 */
async function fetchSnapshot() {
    const client = getDigestClient();
    if (!client || typeof client.fetch !== 'function') {
        throw new Error('DigestAuth client ไม่พร้อม — ติดตั้ง digest-fetch: npm install digest-fetch');
    }

    const url = `${config.baseUrl}${config.snapshotEndpoint}`;
    let lastError = null;

    for (let attempt = 1; attempt <= config.maxRetries; attempt++) {
        try {
            console.log(`[CameraService] Fetching snapshot (attempt ${attempt}/${config.maxRetries}): ${url}`);

            // สร้าง AbortController สำหรับ timeout
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), config.timeoutMs);

            const response = await client.fetch(url, {
                method: 'GET',
                headers: {
                    'Accept': 'image/jpeg',
                    'Connection': 'keep-alive'
                },
                signal: controller.signal,
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                throw new Error(`Camera returned HTTP ${response.status}: ${response.statusText}`);
            }

            const arrayBuffer = await response.arrayBuffer();
            const buffer = Buffer.from(arrayBuffer);

            // ตรวจสอบขนาดภาพ
            if (buffer.length < 100) {
                throw new Error(`Image too small: ${buffer.length} bytes`);
            }

            // ตรวจสอบ JPEG header (FF D8)
            const isJPEG = buffer[0] === 0xFF && buffer[1] === 0xD8;
            if (!isJPEG) {
                console.warn('[CameraService] Warning: Response might not be a valid JPEG image');
            }

            console.log(`[CameraService] Snapshot fetched: ${buffer.length} bytes (JPEG: ${isJPEG ? 'Yes' : 'No'})`);
            return buffer;

        } catch (err) {
            lastError = err;
            const isAbort = err.name === 'AbortError';
            console.error(`[CameraService] Attempt ${attempt} failed: ${isAbort ? 'TIMEOUT' : err.message}`);

            if (attempt < config.maxRetries) {
                // รอ 1 วินาทีก่อน retry
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
        }
    }

    throw new Error(`กล้อง offline หรือไม่สามารถดึงภาพได้หลังจากลอง ${config.maxRetries} ครั้ง: ${lastError?.message}`);
}

/**
 * Save snapshot เป็น JPG file
 * @param {Buffer} imageBuffer
 * @returns {Promise<{ filePath: string, fileName: string, fileSize: number }>}
 */
async function saveSnapshot(imageBuffer) {
    await fs.mkdir(SNAPSHOTS_DIR, { recursive: true });

    const timestamp = getTimestamp();
    const fileName = `cam1_${timestamp}.jpg`;
    const filePath = path.join(SNAPSHOTS_DIR, fileName);

    await fs.writeFile(filePath, imageBuffer);

    console.log(`[CameraService] Snapshot saved: ${filePath} (${imageBuffer.length} bytes)`);

    return {
        filePath,
        fileName,
        fileSize: imageBuffer.length,
        timestamp: getDateTimeString(),
    };
}

/**
 * Save AI result เป็น JSON
 * @param {Object} result - ผลลัพธ์จาก AI
 * @returns {Promise<string>} path ของ JSON file
 */
async function saveResult(result) {
    await fs.mkdir(RESULTS_DIR, { recursive: true });

    const timestamp = getTimestamp();
    const fileName = `result_${timestamp}.json`;
    const filePath = path.join(RESULTS_DIR, fileName);

    await fs.writeFile(filePath, JSON.stringify(result, null, 2), 'utf-8');

    console.log(`[CameraService] Result saved: ${filePath}`);

    return filePath;
}

/**
 * ดึง snapshot ล่าสุดจาก storage
 * @returns {Promise<Object|null>}
 */
async function getLatestSnapshot() {
    try {
        await fs.mkdir(SNAPSHOTS_DIR, { recursive: true });
        await fs.mkdir(ANNOTATED_DIR, { recursive: true });

        // อ่าน snapshots — เฉพาะ original (ไม่รวม annotated)
        const files = await fs.readdir(SNAPSHOTS_DIR);
        const originalFiles = files.filter(f => f.endsWith('.jpg') && !f.startsWith('annotated_')).sort().reverse();

        if (originalFiles.length === 0) return null;

        const fileName = originalFiles[0];
        const filePath = path.join(SNAPSHOTS_DIR, fileName);
        const stat = await fs.stat(filePath);

        const result = {
            fileName,
            filePath: `/snapshots/${fileName}`,
            fileSize: stat.size,
            lastModified: stat.mtime.toISOString(),
        };

        // ★ หา annotated จากโฟลเดอร์ /annotated/ (ไม่ใช่ /snapshots/)
        const annotatedFileName = fileName.replace('cam1_', 'annotated_cam1_');
        const annotatedFullPath = path.join(ANNOTATED_DIR, annotatedFileName);
        try {
            await fs.access(annotatedFullPath);
            result.annotatedFileName = annotatedFileName;
            result.annotatedFilePath = `/annotated/${annotatedFileName}`;
        } catch (e) {
            // ไม่มีภาพ annotated — ลองหาล่าสุดในโฟลเดอร์
            try {
                const annotatedFiles = await fs.readdir(ANNOTATED_DIR);
                const sortedAnnotated = annotatedFiles.filter(f => f.endsWith('.jpg')).sort().reverse();
                if (sortedAnnotated.length > 0) {
                    result.annotatedFileName = sortedAnnotated[0];
                    result.annotatedFilePath = `/annotated/${sortedAnnotated[0]}`;
                }
            } catch (e2) { /* ignore */ }
        }

        return result;
    } catch (err) {
        console.error('[CameraService] getLatestSnapshot error:', err.message);
        return null;
    }
}

/**
 * ดึงผลลัพธ์ล่าสุด
 * @returns {Promise<Object|null>}
 */
async function getLatestResult() {
    try {
        await fs.mkdir(RESULTS_DIR, { recursive: true });
        const files = await fs.readdir(RESULTS_DIR);
        const jsonFiles = files.filter(f => f.endsWith('.json')).sort().reverse();

        if (jsonFiles.length === 0) return null;

        const fileName = jsonFiles[0];
        const filePath = path.join(RESULTS_DIR, fileName);
        const content = await fs.readFile(filePath, 'utf-8');

        return JSON.parse(content);
    } catch (err) {
        console.error('[CameraService] getLatestResult error:', err.message);
        return null;
    }
}

module.exports = {
    fetchSnapshot,
    saveSnapshot,
    saveResult,
    getLatestSnapshot,
    getLatestResult,
    getTimestamp,
    getDateTimeString,
    config,
    SNAPSHOTS_DIR,
    RESULTS_DIR,
    ANNOTATED_DIR,
};

