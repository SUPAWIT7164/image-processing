/**
 * Snapshot Worker
 * จัดการ loop อัตโนมัติสำหรับดึงภาพนิ่งจากกล้อง + AI processing
 * 
 * - ใช้ setInterval สำหรับ loop
 * - default interval = 2 นาที (ตั้งค่าได้ 1–5 นาที)
 * - ป้องกัน start loop ซ้อน
 * - ป้องกัน capture ซ้อน (ถ้ายังไม่เสร็จจะข้าม)
 * - เก็บ log ประวัติ capture
 * - loop ทำงานไปเรื่อยๆจนกว่าจะกด stop
 */

const cameraService = require('./camera.service');
const { processImage, drawAnnotations } = require('../../ai/imageProcessor');
const databaseService = require('./database.service');
const fs = require('fs').promises;
const path = require('path');
require('dotenv').config();

const ANNOTATED_DIR = path.join(__dirname, '../../storage/annotated');

class SnapshotWorker {
    constructor() {
        this.intervalId = null;
        this.intervalMinutes = parseInt(process.env.DEFAULT_INTERVAL_MINUTES) || 2;
        this.isRunning = false;
        this.isProcessing = false;
        this.logs = [];
        this.maxLogs = 200;
        this.totalCaptures = 0;
        this.totalErrors = 0;
        this.lastCapture = null;
        this.startedAt = null;
    }

    /**
     * เริ่ม loop อัตโนมัติ — ทำงานไปเรื่อยๆจนกว่าจะเรียก stopLoop()
     * @param {number} intervalMinutes — 1–5 นาที
     * @returns {{ success: boolean, message: string }}
     */
    startLoop(intervalMinutes) {
        if (this.isRunning) {
            return {
                success: false,
                message: 'Loop กำลังทำงานอยู่แล้ว — กรุณาหยุดก่อนแล้วเริ่มใหม่',
            };
        }

        const interval = Math.max(1, Math.min(5, parseInt(intervalMinutes) || this.intervalMinutes));
        this.intervalMinutes = interval;
        const intervalMs = interval * 60 * 1000;

        console.log(`[SnapshotWorker] ▶ Starting loop: every ${interval} minute(s) — will run until STOP`);

        this.isRunning = true;
        this.startedAt = new Date().toISOString();

        // ทำงานทันทีครั้งแรก
        this._safeCapture();

        // ตั้ง setInterval — ทำงานไปเรื่อยๆ
        this.intervalId = setInterval(() => {
            this._safeCapture();
        }, intervalMs);

        return {
            success: true,
            message: `Loop เริ่มทำงาน — ถ่ายภาพทุก ${interval} นาที (ทำงานจนกว่าจะกด STOP)`,
            intervalMinutes: interval,
        };
    }

    /**
     * หยุด loop อัตโนมัติ
     * @returns {{ success: boolean, message: string }}
     */
    stopLoop() {
        if (!this.isRunning) {
            return {
                success: true,
                message: 'Loop ไม่ได้ทำงานอยู่',
            };
        }

        if (this.intervalId) {
            clearInterval(this.intervalId);
            this.intervalId = null;
        }

        this.isRunning = false;
        this.startedAt = null;

        console.log('[SnapshotWorker] ■ Loop stopped');

        return {
            success: true,
            message: `Loop หยุดทำงานแล้ว (ถ่ายไป ${this.totalCaptures} ครั้ง, error ${this.totalErrors} ครั้ง)`,
        };
    }

    /**
     * เปลี่ยน interval (restart loop ถ้ากำลังทำงาน)
     * @param {number} minutes — 1–5
     * @returns {{ success: boolean, message: string }}
     */
    setInterval(minutes) {
        const min = Math.max(1, Math.min(5, parseInt(minutes) || 2));
        const wasRunning = this.isRunning;

        if (wasRunning) {
            this.stopLoop();
        }

        this.intervalMinutes = min;

        if (wasRunning) {
            return this.startLoop(min);
        }

        return {
            success: true,
            message: `อัปเดต interval เป็น ${min} นาที`,
            intervalMinutes: min,
        };
    }

    /**
     * Safe capture wrapper — จับ error ทุกกรณี ไม่ให้ loop หยุด
     */
    async _safeCapture() {
        try {
            await this._doCapture();
        } catch (err) {
            console.error('[SnapshotWorker] _safeCapture unexpected error:', err.message);
            // อย่าให้ error หยุด loop
        }
    }

    /**
     * ดึง snapshot + AI processing (เรียกจาก loop หรือเรียกตรง)
     * @returns {Promise<Object>}
     */
    async _doCapture() {
        if (this.isProcessing) {
            console.log('[SnapshotWorker] ⏭ ยังประมวลผลรอบก่อนอยู่ — ข้าม');
            return null;
        }

        this.isProcessing = true;
        const startTime = Date.now();
        const logEntry = {
            id: Date.now(),
            timestamp: new Date().toISOString(),
            success: false,
            error: null,
            snapshot: null,
            aiResult: null,
            duration: 0,
        };

        try {
            // ===== Step 1: Fetch snapshot from camera =====
            console.log('[SnapshotWorker] Step 1: Fetching snapshot from camera...');
            const imageBuffer = await cameraService.fetchSnapshot();
            console.log(`[SnapshotWorker] Snapshot fetched: ${imageBuffer.length} bytes`);

            // ===== Step 2: Save image as JPG =====
            console.log('[SnapshotWorker] Step 2: Saving image...');
            const savedInfo = await cameraService.saveSnapshot(imageBuffer);
            console.log(`[SnapshotWorker] Image saved: ${savedInfo.fileName}`);

            logEntry.snapshot = {
                filePath: `/snapshots/${savedInfo.fileName}`,
                fileName: savedInfo.fileName,
                fileSize: savedInfo.fileSize,
            };

            // ===== Step 3: AI Image Processing =====
            console.log('[SnapshotWorker] Step 3: Running AI image processing...');
            let aiResult;
            try {
                aiResult = await processImage(savedInfo.filePath);
                console.log(`[SnapshotWorker] AI result: ${aiResult.people} people, ${aiResult.faces} faces (${aiResult.processingTimeMs}ms)`);
            } catch (aiErr) {
                console.error('[SnapshotWorker] AI processing failed:', aiErr.message);
                // สร้าง default result ให้ยังบันทึกได้
                aiResult = {
                    people: 0,
                    faces: 0,
                    confidence: 0,
                    aiAvailable: false,
                    imageSize: { width: 0, height: 0 },
                    details: { persons: [], error: aiErr.message },
                    processingTimeMs: Date.now() - startTime,
                };
            }

            logEntry.aiResult = {
                people: aiResult.people,
                faces: aiResult.faces,
                confidence: aiResult.confidence,
                aiAvailable: aiResult.aiAvailable,
                processingTimeMs: aiResult.processingTimeMs,
            };

            // ===== Step 3.5: Draw annotations (วงกลมรอบหัวคน) =====
            let annotatedFileName = null;
            try {
                if (aiResult.people > 0 && aiResult.details?.persons?.length > 0) {
                    console.log('[SnapshotWorker] Step 3.5: Drawing annotations on image...');

                    const detections = (aiResult.details.persons || []).map(p => ({
                        normBbox: [p.bbox.x, p.bbox.y, p.bbox.width, p.bbox.height],
                        score: p.confidence,
                    }));

                    // ★ Wrap drawAnnotations ใน timeout เพื่อป้องกัน hang
                    const annotatedBuffer = await Promise.race([
                        drawAnnotations(imageBuffer, detections),
                        new Promise((_, reject) => 
                            setTimeout(() => reject(new Error('Annotation timeout (30s)')), 30000)
                        ),
                    ]);

                    // Save annotated image to /storage/annotated/ folder
                    annotatedFileName = savedInfo.fileName.replace('cam1_', 'annotated_cam1_');
                    await fs.mkdir(ANNOTATED_DIR, { recursive: true });
                    const annotatedPath = path.join(ANNOTATED_DIR, annotatedFileName);
                    await fs.writeFile(annotatedPath, annotatedBuffer);

                    console.log(`[SnapshotWorker] Annotated image saved: ${annotatedFileName} (${annotatedBuffer.length} bytes)`);

                    // ★ FIX: path ต้องเป็น /annotated/ ไม่ใช่ /snapshots/
                    logEntry.snapshot.annotatedFilePath = `/annotated/${annotatedFileName}`;
                    logEntry.snapshot.annotatedFileName = annotatedFileName;
                } else {
                    console.log('[SnapshotWorker] Step 3.5: No people detected — skip annotation');
                }
            } catch (annotErr) {
                console.warn('[SnapshotWorker] Annotation failed (non-critical):', annotErr.message);
                // Continue without annotation
            }

            // ===== Step 4: Save result as JSON =====
            console.log('[SnapshotWorker] Step 4: Saving result JSON...');
            const jsonResult = {
                filename: savedInfo.fileName,
                annotatedFilename: annotatedFileName,
                people: aiResult.people,
                faces: aiResult.faces,
                confidence: aiResult.confidence,
                time: cameraService.getDateTimeString(),
                details: aiResult.details,
            };
            await cameraService.saveResult(jsonResult);
            console.log('[SnapshotWorker] Result JSON saved');

            // ===== Step 5: Save to Database =====
            try {
                console.log('[SnapshotWorker] Step 5: Saving to database...');
                const detections = (aiResult.details?.persons || []).map((p, idx) => ({
                    index: idx,
                    confidence: p.confidence,
                    bbox: p.bbox,
                    detectedAtScale: p.detectedAtScale,
                }));

                const logId = await databaseService.saveProcessingLog({
                    cameraId: 'cam1',
                    snapshotFilename: savedInfo.fileName,
                    snapshotPath: `/snapshots/${savedInfo.fileName}`,
                    annotatedFilename: annotatedFileName,
                    annotatedPath: annotatedFileName ? `/annotated/${annotatedFileName}` : null,
                    peopleCount: aiResult.people,
                    facesCount: aiResult.faces,
                    confidence: aiResult.confidence,
                    processingTimeMs: aiResult.processingTimeMs,
                    imageWidth: aiResult.imageSize?.width,
                    imageHeight: aiResult.imageSize?.height,
                    imageSizeBytes: savedInfo.fileSize,
                    detectionDetails: aiResult.details,
                    status: 'success',
                    detections: detections,
                });

                console.log(`[SnapshotWorker] Database saved: log_id=${logId}`);
                logEntry.dbLogId = logId;
            } catch (dbErr) {
                console.warn('[SnapshotWorker] Database save failed (non-critical):', dbErr.message);
            }

            logEntry.success = true;
            this.totalCaptures++;
            this.lastCapture = logEntry;

            console.log(`[SnapshotWorker] ✅ Capture #${this.totalCaptures} complete — ${aiResult.people} people detected`);

        } catch (err) {
            console.error('[SnapshotWorker] ❌ Capture error:', err.message);
            logEntry.error = err.message;
            this.totalErrors++;
            this.lastCapture = logEntry;
        } finally {
            logEntry.duration = Date.now() - startTime;
            this.isProcessing = false;

            // เพิ่ม log (ใหม่สุดอยู่หน้าสุด)
            this.logs.unshift(logEntry);
            if (this.logs.length > this.maxLogs) {
                this.logs = this.logs.slice(0, this.maxLogs);
            }

            console.log(`[SnapshotWorker] Loop running: ${this.isRunning} | Total: ${this.totalCaptures} | Errors: ${this.totalErrors}`);
        }

        return logEntry;
    }

    /**
     * ถ่ายภาพทันที (ไม่ต้องรอ loop)
     * @returns {Promise<Object>}
     */
    async captureNow() {
        return await this._doCapture();
    }

    /**
     * ดึงสถานะ
     */
    getStatus() {
        return {
            isRunning: this.isRunning,
            isProcessing: this.isProcessing,
            intervalMinutes: this.intervalMinutes,
            totalCaptures: this.totalCaptures,
            totalErrors: this.totalErrors,
            startedAt: this.startedAt,
            lastCapture: this.lastCapture,
        };
    }

    /**
     * ดึง log ประวัติ
     * @param {number} limit
     */
    getLogs(limit = 50) {
        return this.logs.slice(0, limit);
    }
}

// Singleton
const snapshotWorker = new SnapshotWorker();

module.exports = snapshotWorker;
