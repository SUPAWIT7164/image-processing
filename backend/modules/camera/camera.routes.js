/**
 * Camera Routes
 * เชื่อม API endpoints สำหรับ IP Camera Snapshot & Image Processing
 * 
 * POST /api/camera/start    — เริ่ม loop อัตโนมัติ
 * POST /api/camera/stop     — หยุด loop อัตโนมัติ
 * POST /api/camera/interval — เปลี่ยน interval
 * POST /api/camera/capture  — ถ่ายภาพทันที
 * GET  /api/camera/latest   — ดูภาพ + ผลลัพธ์ล่าสุด
 * GET  /api/camera/status   — ดูสถานะ loop
 * GET  /api/camera/logs     — ดูประวัติ capture
 */

const express = require('express');
const router = express.Router();
const cameraController = require('./camera.controller');

// ---- POST endpoints ----

// POST /api/camera/start — เริ่ม loop
router.post('/start', cameraController.startLoop.bind(cameraController));

// POST /api/camera/stop — หยุด loop
router.post('/stop', cameraController.stopLoop.bind(cameraController));

// POST /api/camera/interval — เปลี่ยน interval
router.post('/interval', cameraController.setInterval.bind(cameraController));

// POST /api/camera/capture — ถ่ายภาพทันที + AI processing
router.post('/capture', cameraController.captureNow.bind(cameraController));

// ---- GET endpoints ----

// GET /api/camera/latest — ดูภาพ + ผลลัพธ์ล่าสุด
router.get('/latest', cameraController.getLatest.bind(cameraController));

// GET /api/camera/status — ดูสถานะ loop
router.get('/status', cameraController.getStatus.bind(cameraController));

// GET /api/camera/logs — ดูประวัติ
router.get('/logs', cameraController.getLogs.bind(cameraController));

module.exports = router;





