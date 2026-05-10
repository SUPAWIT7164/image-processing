import axios from 'axios'

// Create instance with custom config
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api',
  timeout: 120000, // 120 seconds — AI processing อาจใช้เวลา 30-90 วินาที
  headers: {
    'Content-Type': 'application/json',
  },
})

// Request interceptor
api.interceptors.request.use(
  config => {
    // สามารถเพิ่ม token ได้ที่นี่ในอนาคต
    return config
  },
  error => {
    return Promise.reject(error)
  },
)

// Response interceptor
api.interceptors.response.use(
  response => response,
  error => {
    if (error.code === 'ECONNABORTED') {
      console.error('Request Timeout — AI processing อาจใช้เวลานาน')
      return Promise.reject(error)
    }

    if (error.message === 'Request aborted') {
      return Promise.reject(error)
    }

    if (error.response) {
      if (error.response.status !== 502 && error.response.status !== 503) {
        const message = error.response.data?.message || 'เกิดข้อผิดพลาด'
        console.error('API Error:', message)
      }
    } else if (error.request) {
      // ERR_CONNECTION_RESET มักเกิดเมื่อ request นาน (เช่น /capture) แล้ว proxy/server ปิด connection
      const isConnectionReset = (error.message || '').toLowerCase().includes('network error') &&
        (error.code === 'ERR_NETWORK' || error.code === 'ECONNRESET')
      if (isConnectionReset) {
        console.error(
          'Network Error (connection reset). ถ้าเพิ่งกด Capture: การประมวลผลภาพอาจใช้เวลา 30–90 วินาที และ server/proxy อาจ timeout — ลองรอแล้วกดใหม่อีกครั้ง หรือรัน backend ตรง (node server.js) แทนผ่าน IIS'
        )
      } else {
        console.error('Network Error:', error.message)
      }
    }

    return Promise.reject(error)
  },
)

export default api

