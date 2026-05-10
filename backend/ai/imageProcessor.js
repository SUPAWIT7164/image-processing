/**
 * Image Processor (AI) — COCO-SSD Person Detection
 *
 * กลยุทธ์สำหรับกล้องวงจรปิด:
 *   1) Multi-Scale Detection — detect ที่หลาย resolution
 *   2) Image Tiling — ตัดภาพเป็น grid แล้ว detect แต่ละ tile
 *      ทำให้คนที่อยู่ไกล/ตัวเล็กในภาพรวม กลายเป็นตัวใหญ่ใน tile
 *   3) NMS — merge ผลจากทุก scale + tile เพื่อลด duplicate
 */

const fs = require('fs').promises;
const path = require('path');

let sharp = null;
let tf = null;
let _cocoModel = null;
let _initPromise = null;

const CONFIG = {
    // Full-image scales
    fullScales: [1920, 1280],

    // Tiling: ตัดภาพเป็น grid แล้ว detect แต่ละ tile
    // 3x2 grid with 20% overlap → แต่ละ tile detect ที่ 800px
    tileGrid: { cols: 3, rows: 2 },
    tileOverlap: 0.20,
    tileDetectWidth: 800,

    // Detection thresholds
    modelMinScore: 0.15,     // ส่งให้ model.detect() — ค่าต่ำเพื่อจับคนที่ถูกบังบางส่วน
    minFinalScore: 0.25,     // กรองรอบสุดท้ายหลัง NMS

    // NMS
    nmsIouThreshold: 0.40,

    // Max detections per call
    maxDetections: 50,
};

function getSharp() {
    if (!sharp) {
        try {
            sharp = require('sharp');
        } catch (e) {
            console.warn('[ImageProcessor] sharp not available:', e.message);
        }
    }
    return sharp;
}

async function getCocoModel() {
    if (_cocoModel) return _cocoModel;
    if (_initPromise) return _initPromise;

    _initPromise = (async () => {
        try {
            console.log('[ImageProcessor] Loading TensorFlow.js (WASM backend)...');
            tf = require('@tensorflow/tfjs');
            require('@tensorflow/tfjs-backend-wasm');
            await tf.setBackend('wasm');
            await tf.ready();
            console.log(`[ImageProcessor] TF.js backend: ${tf.getBackend()}`);

            console.log('[ImageProcessor] Loading COCO-SSD model...');
            const cocoSsd = require('@tensorflow-models/coco-ssd');
            _cocoModel = await cocoSsd.load({ base: 'mobilenet_v2' });
            console.log('[ImageProcessor] COCO-SSD model loaded');

            return _cocoModel;
        } catch (err) {
            console.error('[ImageProcessor] Failed to load COCO-SSD:', err.message);
            _initPromise = null;
            throw err;
        }
    })();

    return _initPromise;
}

// ====== NMS ======

function computeIoU(boxA, boxB) {
    const xA = Math.max(boxA[0], boxB[0]);
    const yA = Math.max(boxA[1], boxB[1]);
    const xB = Math.min(boxA[0] + boxA[2], boxB[0] + boxB[2]);
    const yB = Math.min(boxA[1] + boxA[3], boxB[1] + boxB[3]);

    const interArea = Math.max(0, xB - xA) * Math.max(0, yB - yA);
    const unionArea = boxA[2] * boxA[3] + boxB[2] * boxB[3] - interArea;
    return unionArea > 0 ? interArea / unionArea : 0;
}

function nonMaxSuppression(detections, iouThreshold) {
    const sorted = [...detections].sort((a, b) => b.score - a.score);
    const kept = [];

    for (const det of sorted) {
        let isDuplicate = false;
        for (const existing of kept) {
            if (computeIoU(det.normBbox, existing.normBbox) > iouThreshold) {
                isDuplicate = true;
                if (det.score > existing.score) existing.score = det.score;
                break;
            }
        }
        if (!isDuplicate) kept.push(det);
    }

    return kept;
}

// ====== Detection helpers ======

/**
 * Detect persons จาก image buffer ที่ resize แล้ว
 * คืน detections ใน normalized coords ของ buffer นั้น
 */
async function detectOnBuffer(model, imageBuffer, detectWidth, sharpLib) {
    const enhanced = await sharpLib(imageBuffer)
        .resize({ width: detectWidth, fit: 'inside' })
        .sharpen({ sigma: 1.0 })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    const w = enhanced.info.width;
    const h = enhanced.info.height;

    const inputTensor = tf.tensor3d(
        new Uint8Array(enhanced.data),
        [h, w, 3],
        'int32'
    );

    let predictions;
    try {
        predictions = await model.detect(inputTensor, CONFIG.maxDetections, CONFIG.modelMinScore);
    } finally {
        inputTensor.dispose();
    }

    const persons = predictions
        .filter(p => p.class === 'person')
        .map(p => ({
            score: p.score,
            normBbox: [
                Math.max(0, p.bbox[0] / w),
                Math.max(0, p.bbox[1] / h),
                Math.min(1, p.bbox[2] / w),
                Math.min(1, p.bbox[3] / h),
            ],
        }));

    const allObjects = predictions.map(p => ({ class: p.class, score: p.score }));

    return { persons, allObjects, width: w, height: h };
}

/**
 * Full-image detection ที่หนึ่ง scale
 * คืน detections ใน normalized coords ของภาพต้นฉบับ
 */
async function detectFullScale(model, originalBuffer, scaleWidth, sharpLib) {
    const result = await detectOnBuffer(model, originalBuffer, scaleWidth, sharpLib);

    return result.persons.map(p => ({
        class: 'person',
        score: p.score,
        normBbox: p.normBbox,
        source: `full-${scaleWidth}`,
    }));
}

/**
 * Tile-based detection — ตัดภาพเป็น grid แล้ว detect แต่ละ tile
 * แปลง coords กลับเป็น normalized ของภาพต้นฉบับ
 */
async function detectTiles(model, originalBuffer, sharpLib) {
    const metadata = await sharpLib(originalBuffer).metadata();
    const origW = metadata.width;
    const origH = metadata.height;

    const { cols, rows } = CONFIG.tileGrid;
    const overlap = CONFIG.tileOverlap;

    // คำนวณขนาด tile + overlap
    const tileW = Math.round(origW / cols);
    const tileH = Math.round(origH / rows);
    const overlapW = Math.round(tileW * overlap);
    const overlapH = Math.round(tileH * overlap);

    const allDetections = [];

    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            const left = Math.max(0, col * tileW - overlapW);
            const top = Math.max(0, row * tileH - overlapH);
            const right = Math.min(origW, (col + 1) * tileW + overlapW);
            const bottom = Math.min(origH, (row + 1) * tileH + overlapH);
            const cropW = right - left;
            const cropH = bottom - top;

            try {
                // Crop tile จากภาพต้นฉบับ
                const tileBuffer = await sharpLib(originalBuffer)
                    .extract({ left, top, width: cropW, height: cropH })
                    .toBuffer();

                const result = await detectOnBuffer(model, tileBuffer, CONFIG.tileDetectWidth, sharpLib);

                // แปลง normalized coords ของ tile → normalized coords ของภาพเต็ม
                for (const p of result.persons) {
                    const globalX = (left + p.normBbox[0] * cropW) / origW;
                    const globalY = (top + p.normBbox[1] * cropH) / origH;
                    const globalW = (p.normBbox[2] * cropW) / origW;
                    const globalH = (p.normBbox[3] * cropH) / origH;

                    allDetections.push({
                        class: 'person',
                        score: p.score,
                        normBbox: [globalX, globalY, globalW, globalH],
                        source: `tile-${row}x${col}`,
                    });
                }
            } catch (tileErr) {
                console.warn(`[ImageProcessor] Tile ${row}x${col} failed:`, tileErr.message);
            }
        }
    }

    return allDetections;
}

// ====== Main Processing Function ======

async function processImage(imagePath) {
    const startTime = Date.now();
    console.log(`[ImageProcessor] Processing image: ${imagePath}`);

    return await Promise.race([
        (async () => {
            const originalBuffer = await fs.readFile(imagePath);
            console.log(`[ImageProcessor] Image loaded: ${originalBuffer.length} bytes`);

            const sharpLib = getSharp();
            if (!sharpLib) throw new Error('sharp library not available');

            const metadata = await sharpLib(originalBuffer).metadata();
            const origWidth = metadata.width;
            const origHeight = metadata.height;
            console.log(`[ImageProcessor] Original resolution: ${origWidth}x${origHeight}`);

            let allDetections = [];
            let classCountsAll = {};
            let aiAvailable = false;

            try {
                const model = await getCocoModel();
                aiAvailable = true;

                // ===== Phase 1: Full-image multi-scale detection =====
                console.log(`[ImageProcessor] Phase 1: Full-image detection at ${CONFIG.fullScales.join(', ')}px`);
                for (const scaleWidth of CONFIG.fullScales) {
                    try {
                        const dets = await detectFullScale(model, originalBuffer, scaleWidth, sharpLib);
                        console.log(`[ImageProcessor]   Full ${scaleWidth}px: ${dets.length} persons`);
                        allDetections.push(...dets);
                    } catch (err) {
                        console.warn(`[ImageProcessor]   Full ${scaleWidth}px failed:`, err.message);
                    }
                    await new Promise(resolve => setImmediate(resolve));
                }

                // ===== Phase 2: Tile-based detection =====
                console.log(`[ImageProcessor] Phase 2: Tile detection (${CONFIG.tileGrid.cols}x${CONFIG.tileGrid.rows} grid, overlap ${CONFIG.tileOverlap * 100}%)`);
                try {
                    const tileDets = await detectTiles(model, originalBuffer, sharpLib);
                    console.log(`[ImageProcessor]   Tiles: ${tileDets.length} persons from ${CONFIG.tileGrid.cols * CONFIG.tileGrid.rows} tiles`);
                    allDetections.push(...tileDets);
                } catch (err) {
                    console.warn(`[ImageProcessor]   Tile detection failed:`, err.message);
                }

                console.log(`[ImageProcessor] Total detections before NMS: ${allDetections.length}`);

                // ===== Phase 3: NMS =====
                allDetections = nonMaxSuppression(allDetections, CONFIG.nmsIouThreshold);
                console.log(`[ImageProcessor] After NMS: ${allDetections.length} unique persons`);

                allDetections = allDetections.filter(d => d.score >= CONFIG.minFinalScore);
                console.log(`[ImageProcessor] After final filter (>=${CONFIG.minFinalScore}): ${allDetections.length} persons`);

                // Cleanup
                try {
                    if (tf && typeof tf.engine === 'function') {
                        const numTensors = tf.engine().state.numTensors;
                        if (numTensors > 50) {
                            console.warn(`[ImageProcessor] ${numTensors} tensors in memory`);
                            if (global.gc) global.gc();
                        }
                    }
                } catch (e) { /* ignore */ }

            } catch (err) {
                console.error('[ImageProcessor] AI detection failed:', err.message);
            }

            const people = allDetections.length;
            const confidence = people > 0
                ? allDetections.reduce((sum, d) => sum + d.score, 0) / people
                : 0;

            const personDetails = allDetections.map((d, i) => ({
                index: i,
                confidence: d.score,
                bbox: {
                    x: d.normBbox[0],
                    y: d.normBbox[1],
                    width: d.normBbox[2],
                    height: d.normBbox[3],
                },
                source: d.source,
            }));

            const duration = Date.now() - startTime;

            const result = {
                people,
                faces: people,
                confidence: Math.round(confidence * 100) / 100,
                aiAvailable,
                imageSize: { width: origWidth, height: origHeight, originalBytes: originalBuffer.length },
                details: {
                    persons: personDetails,
                    classCountsAllScales: classCountsAll,
                    fullScales: CONFIG.fullScales,
                    tileGrid: CONFIG.tileGrid,
                    nmsIouThreshold: CONFIG.nmsIouThreshold,
                    minFinalScore: CONFIG.minFinalScore,
                },
                processingTimeMs: duration,
            };

            console.log(`[ImageProcessor] ✅ Completed in ${duration}ms — ${people} persons detected, avg confidence: ${(confidence * 100).toFixed(1)}%`);

            return result;
        })(),
        new Promise((_, reject) =>
            setTimeout(() => reject(new Error('AI processing timeout (90s)')), 90000)
        ),
    ]);
}

// ====== Annotation ======

async function drawAnnotations(originalBuffer, personDetections, options = {}) {
    const sharpLib = getSharp();
    if (!sharpLib) return originalBuffer;
    if (!personDetections || personDetections.length === 0) return originalBuffer;

    try {
        const metadata = await sharpLib(originalBuffer).metadata();
        const imgW = metadata.width;
        const imgH = metadata.height;

        const {
            circleColor = '#00FF00',
            circleStroke = 3,
            bboxColor = '#FF6600',
            bboxStroke = 2,
            labelBg = 'rgba(0,0,0,0.7)',
            labelColor = '#FFFFFF',
            showLabel = true,
            showBbox = true,
            showHeadCircle = true,
        } = options;

        let svgElements = '';

        personDetections.forEach((det, i) => {
            const bbox = det.normBbox || [det.bbox?.x, det.bbox?.y, det.bbox?.width, det.bbox?.height];
            if (!bbox || bbox.length < 4) return;

            const bx = Math.round(bbox[0] * imgW);
            const by = Math.round(bbox[1] * imgH);
            const bw = Math.round(bbox[2] * imgW);
            const bh = Math.round(bbox[3] * imgH);

            // หัว = ตรงกลางด้านบนของ body bbox
            const headCenterX = bx + bw / 2;
            const headCenterY = by + bh * 0.08;
            const circleRadius = Math.max(Math.round(bw * 0.22), 10);

            const confidence = det.score !== undefined ? det.score : (det.confidence || 0);
            const confPercent = (confidence * 100).toFixed(0);
            const personNum = i + 1;

            if (showBbox) {
                svgElements += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}"
                    fill="none" stroke="${bboxColor}" stroke-width="${bboxStroke}"
                    stroke-dasharray="8,4" rx="4" ry="4" opacity="0.8" />`;
            }

            if (showHeadCircle) {
                svgElements += `<circle cx="${headCenterX}" cy="${headCenterY}" r="${circleRadius}"
                    fill="none" stroke="${circleColor}" stroke-width="${circleStroke}" opacity="0.9" />`;
                svgElements += `<circle cx="${headCenterX}" cy="${headCenterY}" r="${circleRadius + 2}"
                    fill="none" stroke="${circleColor}" stroke-width="1" opacity="0.4" />`;
            }

            if (showLabel) {
                const labelW = 70;
                const labelH = 22;
                const labelX = bx;
                const labelY = Math.max(by - labelH - 4, 2);
                const fontSize = Math.max(Math.min(Math.round(bw * 0.12), 16), 11);

                svgElements += `<rect x="${labelX}" y="${labelY}" width="${labelW}" height="${labelH}"
                    fill="${labelBg}" rx="4" ry="4" />`;
                svgElements += `<text x="${labelX + 4}" y="${labelY + labelH - 6}"
                    font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="bold"
                    fill="${labelColor}">#${personNum} ${confPercent}%</text>`;
            }
        });

        const summaryText = `Detected: ${personDetections.length} people`;
        svgElements += `
            <rect x="10" y="10" width="${summaryText.length * 11 + 20}" height="36"
                  fill="rgba(106,27,154,0.85)" rx="8" ry="8" />
            <text x="20" y="34" font-family="Arial, sans-serif" font-size="18" font-weight="bold"
                  fill="#FFFFFF">${summaryText}</text>
        `;

        const svgOverlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${imgW}" height="${imgH}">${svgElements}</svg>`;

        const annotatedBuffer = await sharpLib(originalBuffer)
            .composite([{ input: Buffer.from(svgOverlay), top: 0, left: 0 }])
            .jpeg({ quality: 92 })
            .toBuffer();

        console.log(`[ImageProcessor] Annotated: ${annotatedBuffer.length} bytes (${personDetections.length} persons)`);
        return annotatedBuffer;

    } catch (err) {
        console.error('[ImageProcessor] Annotation failed:', err.message);
        return originalBuffer;
    }
}

async function warmup() {
    try {
        console.log('[ImageProcessor] Warming up...');
        await getCocoModel();
        console.log('[ImageProcessor] Warmup complete');
        return true;
    } catch (err) {
        console.warn('[ImageProcessor] Warmup failed:', err.message);
        return false;
    }
}

module.exports = { processImage, drawAnnotations, warmup };
