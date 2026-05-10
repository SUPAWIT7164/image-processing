<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import api from '@/utils/api'

// ---- State ----
const loading = ref(false)
const loopRunning = ref(false)
const loopInterval = ref(2) // default 2 นาที
const isProcessing = ref(false)
const latestSnapshot = ref(null)
const latestResult = ref(null)
const logs = ref([])
const statusInfo = ref(null)
const error = ref(null)
const snackbar = ref(false)
const snackbarText = ref('')
const snackbarColor = ref('success')
const statusTimer = ref(null)
const showAnnotated = ref(true)
const serverOnline = ref(true) // ★ ติดตาม server status

// ---- Computed ----
const backendBaseUrl = computed(() => {
  const base = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api'
  const cleaned = base.replace(/\/api\/?$/, '')
  return cleaned || base
})

const peopleCount = computed(() => latestResult.value?.people ?? '-')
const facesCount = computed(() => latestResult.value?.faces ?? '-')
const confidencePercent = computed(() => {
  if (!latestResult.value?.confidence) return '-'
  return (latestResult.value.confidence * 100).toFixed(0) + '%'
})

// ---- API Functions ----

/**
 * ★ Safe API call wrapper — จับ Network Error + ตั้ง server offline status
 */
async function safeApiCall(fn) {
  try {
    const result = await fn()
    serverOnline.value = true
    return result
  } catch (err) {
    if (!err.response && err.message?.includes('Network Error')) {
      serverOnline.value = false
      console.warn('[Camera] Server offline')
    }
    throw err
  }
}

/**
 * ถ่ายภาพทันที (POST /api/camera/capture)
 */
async function captureNow() {
  loading.value = true
  error.value = null
  try {
    const response = await safeApiCall(() =>
      api.post('/camera/capture', {}, { timeout: 120000 }),
    )
    if (response.data.success) {
      showSnackbar(response.data.message || 'ถ่ายภาพสำเร็จ', 'success')
      await fetchLatest()
      await fetchLogs()
    } else {
      error.value = response.data.message || 'ไม่สามารถถ่ายภาพได้'
      showSnackbar(error.value, 'error')
    }
  } catch (err) {
    const msg = err.response?.data?.message || err.response?.data?.error || err.message || 'เกิดข้อผิดพลาด'
    error.value = msg
    showSnackbar(msg, 'error')
  } finally {
    loading.value = false
  }
}

/**
 * เริ่ม loop (POST /api/camera/start)
 * ★ เมื่อกดเริ่ม → backend loop ทำงานไปเรื่อยๆ + frontend polling ทุก 10 วินาที
 */
async function startLoop() {
  error.value = null
  try {
    const response = await safeApiCall(() =>
      api.post('/camera/start', { interval: loopInterval.value }),
    )
    if (response.data.success) {
      loopRunning.value = true
      showSnackbar(response.data.message, 'success')
      startStatusPolling()
    } else {
      showSnackbar(response.data.message, 'warning')
    }
  } catch (err) {
    const msg = err.response?.data?.message || err.message || 'เกิดข้อผิดพลาด'
    error.value = msg
    showSnackbar(msg, 'error')
  }
}

/**
 * หยุด loop (POST /api/camera/stop)
 * ★ ถ้า server offline → reset frontend state ทันที
 */
async function stopLoop() {
  error.value = null
  try {
    const response = await safeApiCall(() =>
      api.post('/camera/stop'),
    )
    if (response.data.success) {
      loopRunning.value = false
      showSnackbar(response.data.message, 'info')
      stopStatusPolling()
      await fetchStatus()
      await fetchLogs()
    }
  } catch (err) {
    // ★ ถ้า server offline → reset state ให้ user ไม่ติดค้าง
    if (!err.response) {
      loopRunning.value = false
      stopStatusPolling()
      showSnackbar('Server ไม่ตอบสนอง — รีเซ็ตสถานะ loop', 'warning')
      return
    }
    const msg = err.response?.data?.message || err.message || 'เกิดข้อผิดพลาด'
    showSnackbar(msg, 'error')
  }
}

/**
 * เปลี่ยน interval (POST /api/camera/interval)
 */
async function updateInterval() {
  error.value = null
  try {
    const response = await safeApiCall(() =>
      api.post('/camera/interval', { interval: loopInterval.value }),
    )
    if (response.data.success) {
      showSnackbar(response.data.message, 'success')
      await fetchStatus()
    }
  } catch (err) {
    const msg = err.response?.data?.message || err.message || 'เกิดข้อผิดพลาด'
    showSnackbar(msg, 'error')
  }
}

/**
 * ดึงข้อมูลล่าสุด (GET /api/camera/latest)
 */
async function fetchLatest() {
  try {
    const response = await safeApiCall(() => api.get('/camera/latest'))
    if (response.data.success) {
      const data = response.data.data
      latestSnapshot.value = data.snapshot
      latestResult.value = data.result
      if (data.status) {
        statusInfo.value = data.status
        loopRunning.value = data.status.isRunning
        isProcessing.value = data.status.isProcessing
      }
    }
  } catch (err) {
    // ★ Don't log error if server is offline (prevent spam)
    if (serverOnline.value) {
      console.warn('[Camera] fetchLatest error:', err.message)
    }
  }
}

/**
 * ดึงสถานะ loop (GET /api/camera/status)
 */
async function fetchStatus() {
  try {
    const response = await safeApiCall(() => api.get('/camera/status'))
    if (response.data.success) {
      statusInfo.value = response.data.data
      loopRunning.value = response.data.data.isRunning
      isProcessing.value = response.data.data.isProcessing
    }
  } catch (err) {
    if (serverOnline.value) {
      console.warn('[Camera] fetchStatus error:', err.message)
    }
  }
}

/**
 * ดึง logs (GET /api/camera/logs)
 */
async function fetchLogs() {
  try {
    const response = await safeApiCall(() =>
      api.get('/camera/logs', { params: { limit: 50 } }),
    )
    if (response.data.success) {
      logs.value = response.data.data
    }
  } catch (err) {
    if (serverOnline.value) {
      console.warn('[Camera] fetchLogs error:', err.message)
    }
  }
}

// ---- Polling ----
// ★ ทำงานตลอด (ไม่ใช่แค่ตอน loop ทำงาน) — เพื่อ auto-reconnect เมื่อ server กลับมา
function startStatusPolling() {
  stopStatusPolling()
  statusTimer.value = setInterval(async () => {
    await fetchLatest()
    await fetchLogs()
  }, 10000) // ทุก 10 วินาที
}

function stopStatusPolling() {
  if (statusTimer.value) {
    clearInterval(statusTimer.value)
    statusTimer.value = null
  }
}

// ---- Helpers ----
function showSnackbar(text, color = 'success') {
  snackbarText.value = text
  snackbarColor.value = color
  snackbar.value = true
}

function getImageUrl(filePath) {
  if (!filePath) return ''
  return `${backendBaseUrl.value}${filePath}?t=${Date.now()}`
}

function formatDate(dateStr) {
  if (!dateStr) return '-'
  try {
    const d = new Date(dateStr)
    return d.toLocaleString('th-TH', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
  } catch { return dateStr }
}

function formatFileSize(bytes) {
  if (!bytes || typeof bytes !== 'number') return '-'
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB'
}

// ---- Lifecycle ----
onMounted(async () => {
  await fetchStatus()
  await fetchLatest()
  await fetchLogs()

  // ★ เริ่ม polling เสมอ — ไม่ว่า loop จะทำงานหรือไม่
  // ทำให้ frontend อัปเดตอัตโนมัติ + reconnect เมื่อ server กลับมา
  startStatusPolling()
})

onBeforeUnmount(() => {
  stopStatusPolling()
})
</script>

<template>
  <v-container fluid class="pa-4 pa-md-6">
    <!-- ==================== Server Offline Banner ==================== -->
    <v-row v-if="!serverOnline" class="mb-4">
      <v-col cols="12">
        <v-alert type="error" variant="tonal" prominent>
          <template #prepend>
            <v-progress-circular indeterminate size="24" width="3" class="me-3" />
          </template>
          <v-alert-title>Server ไม่ตอบสนอง (Port 5000)</v-alert-title>
          กำลังพยายามเชื่อมต่อใหม่อัตโนมัติ... กรุณาตรวจสอบว่า Backend Server ทำงานอยู่
        </v-alert>
      </v-col>
    </v-row>

    <!-- ==================== Page Header ==================== -->
    <v-row class="mb-4">
      <v-col cols="12">
        <v-card
          color="primary"
          variant="flat"
          style="background: linear-gradient(135deg, #1976D2 0%, #1565C0 50%, #0D47A1 100%);"
        >
          <v-card-text>
            <div class="d-flex align-center justify-space-between flex-wrap ga-4">
              <div class="d-flex align-center ga-4">
                <v-avatar
                  size="80"
                  style="background: rgba(255, 255, 255, 0.2); backdrop-filter: blur(10px);"
                >
                  <v-icon size="40" icon="mdi-cctv" color="white" />
                </v-avatar>
                <div>
                  <h1 class="text-h4 text-white mb-1 font-weight-bold">
                    IP Camera Image Processing
                  </h1>
                  <p class="text-body-1 text-white" style="opacity: 0.9;">
                    ดึงภาพนิ่งจากกล้อง IP Camera → AI ตรวจจับคน → บันทึกผลลัพธ์อัตโนมัติ
                  </p>
                </div>
              </div>
              <!-- Loop Status Badge -->
              <div class="d-flex ga-2">
                <v-chip
                  :color="serverOnline ? (loopRunning ? 'success' : 'default') : 'error'"
                  :variant="loopRunning ? 'elevated' : 'tonal'"
                  size="large"
                  class="font-weight-bold"
                >
                  <v-icon
                    :icon="!serverOnline ? 'mdi-server-off' : (loopRunning ? 'mdi-play-circle' : 'mdi-stop-circle')"
                    class="me-1"
                  />
                  {{ !serverOnline ? 'Server Offline' : (loopRunning ? `Loop ทำงานอยู่ (ทุก ${statusInfo?.intervalMinutes || loopInterval} นาที)` : 'Loop หยุดอยู่') }}
                </v-chip>
              </div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <!-- ==================== Status Cards ==================== -->
    <v-row class="mb-4">
      <v-col cols="12" sm="6" md="3">
        <v-card>
          <v-card-text>
            <div class="d-flex align-center ga-4">
              <v-avatar size="52" color="deep-purple" variant="tonal">
                <v-icon icon="mdi-account-group" size="28" />
              </v-avatar>
              <div>
                <p class="text-body-2 text-medium-emphasis mb-0">จำนวนคนล่าสุด</p>
                <h3 class="text-deep-purple">{{ peopleCount }} คน</h3>
              </div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <v-card>
          <v-card-text>
            <div class="d-flex align-center ga-4">
              <v-avatar size="52" color="info" variant="tonal">
                <v-icon icon="mdi-face-recognition" size="28" />
              </v-avatar>
              <div>
                <p class="text-body-2 text-medium-emphasis mb-0">ใบหน้าที่ตรวจพบ</p>
                <h3 class="text-info">{{ facesCount }}</h3>
              </div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <v-card>
          <v-card-text>
            <div class="d-flex align-center ga-4">
              <v-avatar size="52" color="success" variant="tonal">
                <v-icon icon="mdi-check-decagram" size="28" />
              </v-avatar>
              <div>
                <p class="text-body-2 text-medium-emphasis mb-0">ความมั่นใจ AI</p>
                <h3 class="text-success">{{ confidencePercent }}</h3>
              </div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <v-card>
          <v-card-text>
            <div class="d-flex align-center ga-4">
              <v-avatar
                size="52"
                :color="!serverOnline ? 'error' : (loopRunning ? 'success' : 'grey')"
                variant="tonal"
              >
                <v-icon :icon="!serverOnline ? 'mdi-server-off' : (loopRunning ? 'mdi-sync' : 'mdi-sync-off')" size="28" />
              </v-avatar>
              <div>
                <p class="text-body-2 text-medium-emphasis mb-0">สถานะ</p>
                <h4 :class="!serverOnline ? 'text-error' : (loopRunning ? 'text-success' : 'text-grey')">
                  {{ !serverOnline ? 'Server Offline' : (loopRunning ? 'Loop กำลังทำงาน' : 'หยุดอยู่') }}
                </h4>
              </div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <!-- ==================== Controls + Latest Image ==================== -->
    <v-row class="mb-4">
      <!-- Controls -->
      <v-col cols="12" md="4">
        <v-card>
          <v-card-title class="d-flex align-center ga-2">
            <v-icon icon="mdi-cog" size="22" />
            ตั้งค่า & ควบคุม
          </v-card-title>
          <v-card-text>
            <!-- Interval Selection -->
            <div class="mb-6">
              <p class="text-body-2 text-medium-emphasis mb-2">
                ระยะเวลา Loop (นาที)
              </p>
              <v-slider
                v-model="loopInterval"
                :min="1"
                :max="5"
                :step="1"
                :disabled="loopRunning"
                thumb-label="always"
                color="primary"
                show-ticks="always"
                tick-size="4"
              >
                <template #append>
                  <v-chip color="primary" size="small" class="font-weight-bold">
                    {{ loopInterval }} นาที
                  </v-chip>
                </template>
              </v-slider>
            </div>

            <!-- Action Buttons -->
            <div class="d-flex flex-column ga-3">
              <v-btn
                color="primary"
                size="large"
                block
                :loading="loading"
                :disabled="isProcessing || !serverOnline"
                @click="captureNow"
              >
                <v-icon icon="mdi-camera" class="me-2" />
                ถ่ายภาพทันที
              </v-btn>

              <v-btn
                v-if="!loopRunning"
                color="success"
                size="large"
                block
                :disabled="!serverOnline"
                @click="startLoop"
              >
                <v-icon icon="mdi-play-circle" class="me-2" />
                เริ่มลูป (ทุก {{ loopInterval }} นาที)
              </v-btn>

              <v-btn
                v-else
                color="error"
                size="large"
                block
                @click="stopLoop"
              >
                <v-icon icon="mdi-stop-circle" class="me-2" />
                หยุดลูป
              </v-btn>

              <v-btn
                v-if="loopRunning"
                color="warning"
                variant="tonal"
                size="large"
                block
                :disabled="!serverOnline"
                @click="updateInterval"
              >
                <v-icon icon="mdi-timer-cog" class="me-2" />
                เปลี่ยน Interval
              </v-btn>
            </div>

            <!-- Loading Indicator for capture -->
            <v-alert
              v-if="loading"
              type="info"
              variant="tonal"
              class="mt-4"
              density="compact"
            >
              <template #prepend>
                <v-progress-circular indeterminate size="20" width="2" class="me-2" />
              </template>
              กำลังถ่ายภาพ + AI Processing (อาจใช้เวลา 10-30 วินาที)...
            </v-alert>

            <!-- Processing Indicator -->
            <v-alert
              v-if="isProcessing && !loading"
              type="info"
              variant="tonal"
              class="mt-4"
              density="compact"
            >
              <template #prepend>
                <v-progress-circular indeterminate size="20" width="2" class="me-2" />
              </template>
              กำลังประมวลผลภาพ (loop)...
            </v-alert>

            <!-- Error Alert -->
            <v-alert
              v-if="error"
              type="error"
              variant="tonal"
              class="mt-4"
              density="compact"
              closable
              @click:close="error = null"
            >
              {{ error }}
            </v-alert>

            <!-- Stats -->
            <div v-if="statusInfo" class="mt-4">
              <v-divider class="mb-3" />
              <div class="d-flex flex-column ga-1">
                <p class="text-body-2 text-medium-emphasis mb-0">
                  <v-icon icon="mdi-camera" size="14" class="me-1" />
                  ถ่ายทั้งหมด: {{ statusInfo.totalCaptures || 0 }} ครั้ง
                </p>
                <p class="text-body-2 text-medium-emphasis mb-0">
                  <v-icon icon="mdi-alert-circle" size="14" class="me-1" />
                  Error: {{ statusInfo.totalErrors || 0 }} ครั้ง
                </p>
                <p v-if="statusInfo.startedAt" class="text-body-2 text-medium-emphasis mb-0">
                  <v-icon icon="mdi-clock-start" size="14" class="me-1" />
                  เริ่มเมื่อ: {{ formatDate(statusInfo.startedAt) }}
                </p>
                <p v-if="statusInfo.lastCapture?.timestamp" class="text-body-2 text-medium-emphasis mb-0">
                  <v-icon icon="mdi-clock" size="14" class="me-1" />
                  ล่าสุด: {{ formatDate(statusInfo.lastCapture.timestamp) }}
                </p>
              </div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>

      <!-- Latest Image -->
      <v-col cols="12" md="8">
        <v-card>
          <v-card-title class="d-flex align-center ga-2">
            <v-icon icon="mdi-image" size="22" />
            ภาพล่าสุด
            <v-spacer />
            <!-- Toggle: Original / Annotated -->
            <v-btn-toggle
              v-if="latestSnapshot?.annotatedFilePath"
              v-model="showAnnotated"
              mandatory
              density="compact"
              color="deep-purple"
              variant="outlined"
              class="me-2"
            >
              <v-btn :value="false" size="small">
                <v-icon icon="mdi-image" size="16" class="me-1" />
                ภาพต้นฉบับ
              </v-btn>
              <v-btn :value="true" size="small">
                <v-icon icon="mdi-head-dots-horizontal-outline" size="16" class="me-1" />
                AI วงกลมหัว
              </v-btn>
            </v-btn-toggle>
            <!-- People Count Badge -->
            <v-chip
              v-if="latestResult"
              color="deep-purple"
              size="large"
              class="font-weight-bold"
            >
              <v-icon icon="mdi-account-group" class="me-1" />
              {{ latestResult.people || 0 }} คน
            </v-chip>
          </v-card-title>
          <v-card-text>
            <div
              class="image-container rounded-lg overflow-hidden"
              style="background: #1a1a1a; min-height: 400px; position: relative; display: flex; align-items: center; justify-content: center;"
            >
              <!-- แสดงภาพ annotated -->
              <img
                v-if="showAnnotated && latestSnapshot?.annotatedFilePath"
                :src="getImageUrl(latestSnapshot.annotatedFilePath)"
                style="width: 100%; height: auto; display: block; max-height: 500px; object-fit: contain;"
              >
              <!-- แสดงภาพต้นฉบับ -->
              <img
                v-else-if="latestSnapshot?.filePath"
                :src="getImageUrl(latestSnapshot.filePath)"
                style="width: 100%; height: auto; display: block; max-height: 500px; object-fit: contain;"
              >
              <div
                v-else
                class="text-center pa-8"
                style="color: rgba(255,255,255,0.5);"
              >
                <v-icon icon="mdi-camera-off" size="64" class="mb-3" />
                <p class="text-body-1">
                  ยังไม่มีภาพ — กดปุ่ม "ถ่ายภาพทันที" เพื่อเริ่ม
                </p>
              </div>

              <!-- People Count Overlay -->
              <div
                v-if="latestSnapshot?.filePath && latestResult"
                class="count-overlay"
              >
                <span class="count-badge">{{ latestResult.people || 0 }}</span>
                <span class="count-label">คน</span>
              </div>

              <!-- Annotated Badge -->
              <div
                v-if="showAnnotated && latestSnapshot?.annotatedFilePath"
                class="annotated-badge"
              >
                <v-icon icon="mdi-head-dots-horizontal-outline" size="14" class="me-1" color="white" />
                AI Detection
              </div>
            </div>

            <!-- Image info chips -->
            <div v-if="latestSnapshot" class="mt-3 d-flex align-center ga-2 flex-wrap">
              <v-chip size="small" color="primary" variant="tonal">
                <v-icon icon="mdi-file-image" size="14" class="me-1" />
                {{ showAnnotated && latestSnapshot.annotatedFileName ? latestSnapshot.annotatedFileName : latestSnapshot.fileName }}
              </v-chip>
              <v-chip size="small" variant="tonal">
                {{ formatFileSize(latestSnapshot.fileSize) }}
              </v-chip>
              <v-chip v-if="latestSnapshot.lastModified" size="small" variant="tonal">
                <v-icon icon="mdi-clock" size="14" class="me-1" />
                {{ formatDate(latestSnapshot.lastModified) }}
              </v-chip>
              <v-chip
                v-if="showAnnotated && latestSnapshot.annotatedFilePath"
                size="small" color="deep-purple" variant="tonal"
              >
                <v-icon icon="mdi-head-dots-horizontal-outline" size="14" class="me-1" />
                วงกลมรอบหัวคน
              </v-chip>
            </div>

            <!-- AI Result details -->
            <div v-if="latestResult" class="mt-3">
              <v-divider class="mb-3" />
              <p class="text-subtitle-2 font-weight-bold mb-2">
                <v-icon icon="mdi-brain" size="18" class="me-1" />
                ผลลัพธ์ AI
              </p>
              <div class="d-flex ga-3 flex-wrap">
                <v-chip color="deep-purple" variant="tonal">
                  <v-icon icon="mdi-account" size="14" class="me-1" />
                  People: {{ latestResult.people }}
                </v-chip>
                <v-chip color="info" variant="tonal">
                  <v-icon icon="mdi-face-recognition" size="14" class="me-1" />
                  Faces: {{ latestResult.faces }}
                </v-chip>
                <v-chip color="success" variant="tonal">
                  <v-icon icon="mdi-check" size="14" class="me-1" />
                  Confidence: {{ latestResult.confidence ? (latestResult.confidence * 100).toFixed(0) + '%' : '-' }}
                </v-chip>
                <v-chip v-if="latestResult.time" variant="tonal">
                  <v-icon icon="mdi-clock" size="14" class="me-1" />
                  {{ latestResult.time }}
                </v-chip>
              </div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <!-- ==================== Capture History Log ==================== -->
    <v-row>
      <v-col cols="12">
        <v-card>
          <v-card-title class="d-flex align-center justify-space-between">
            <div class="d-flex align-center ga-2">
              <v-icon icon="mdi-history" size="22" />
              ประวัติการถ่ายภาพ ({{ logs.length }} รายการ)
            </div>
            <v-btn variant="text" color="primary" size="small" @click="fetchLogs">
              <v-icon icon="mdi-refresh" class="me-1" />
              รีเฟรช
            </v-btn>
          </v-card-title>
          <v-card-text>
            <div v-if="logs.length === 0" class="text-center text-medium-emphasis pa-8">
              <v-icon icon="mdi-history" size="48" class="mb-2" />
              <p class="text-body-2">ยังไม่มีประวัติการถ่ายภาพ</p>
            </div>

            <v-table v-else density="compact" hover>
              <thead>
                <tr>
                  <th style="width: 50px;">#</th>
                  <th>เวลา</th>
                  <th>สถานะ</th>
                  <th>ไฟล์</th>
                  <th style="width: 120px;">จำนวนคน</th>
                  <th style="width: 100px;">Faces</th>
                  <th style="width: 100px;">ระยะเวลา</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(log, index) in logs" :key="log.id">
                  <td class="text-medium-emphasis">{{ index + 1 }}</td>
                  <td><span class="text-body-2">{{ formatDate(log.timestamp) }}</span></td>
                  <td>
                    <v-chip :color="log.success ? 'success' : 'error'" size="x-small">
                      {{ log.success ? 'สำเร็จ' : 'ผิดพลาด' }}
                    </v-chip>
                  </td>
                  <td>
                    <span v-if="log.snapshot" class="text-body-2">{{ log.snapshot.fileName }}</span>
                    <span v-else class="text-medium-emphasis">-</span>
                  </td>
                  <td>
                    <v-chip v-if="log.aiResult" color="deep-purple" size="small" variant="tonal" class="font-weight-bold">
                      <v-icon icon="mdi-account-group" size="14" class="me-1" />
                      {{ log.aiResult.people }} คน
                    </v-chip>
                    <span v-else class="text-medium-emphasis">-</span>
                  </td>
                  <td>
                    <span v-if="log.aiResult" class="text-body-2">{{ log.aiResult.faces }}</span>
                    <span v-else class="text-medium-emphasis">-</span>
                  </td>
                  <td><span class="text-body-2">{{ log.duration }}ms</span></td>
                </tr>
              </tbody>
            </v-table>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <!-- ==================== Snackbar ==================== -->
    <v-snackbar v-model="snackbar" :color="snackbarColor" :timeout="3000" location="bottom end">
      {{ snackbarText }}
      <template #actions>
        <v-btn variant="text" @click="snackbar = false">ปิด</v-btn>
      </template>
    </v-snackbar>
  </v-container>
</template>

<style scoped>
.image-container {
  border: 1px solid rgba(0, 0, 0, 0.08);
  transition: all 0.3s ease;
}
.image-container:hover {
  border-color: rgba(0, 0, 0, 0.15);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}
.count-overlay {
  position: absolute;
  top: 16px;
  right: 16px;
  display: flex;
  align-items: center;
  gap: 6px;
  background: rgba(106, 27, 154, 0.85);
  backdrop-filter: blur(8px);
  border-radius: 12px;
  padding: 8px 16px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  z-index: 10;
}
.count-badge {
  font-size: 2rem;
  font-weight: 800;
  color: #fff;
  line-height: 1;
}
.count-label {
  font-size: 0.9rem;
  color: rgba(255, 255, 255, 0.9);
  font-weight: 600;
}
.annotated-badge {
  position: absolute;
  top: 16px;
  left: 16px;
  display: flex;
  align-items: center;
  background: rgba(0, 200, 83, 0.85);
  backdrop-filter: blur(8px);
  border-radius: 8px;
  padding: 4px 12px;
  font-size: 0.75rem;
  font-weight: 700;
  color: #fff;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
  z-index: 10;
}
</style>
