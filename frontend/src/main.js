import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'

// Vuetify
import 'vuetify/styles'
import '@mdi/font/css/materialdesignicons.css'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'

import App from './App.vue'
import CameraPage from './pages/camera.vue'

// Router
const routes = [
  { path: '/', redirect: '/camera' },
  { path: '/camera', name: 'camera', component: CameraPage },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

// Vuetify theme
const vuetify = createVuetify({
  components,
  directives,
  theme: {
    defaultTheme: 'light',
    themes: {
      light: {
        colors: {
          primary: '#1976D2',
          secondary: '#6A1B9A',
          success: '#4CAF50',
          error: '#F44336',
          warning: '#FF9800',
          info: '#2196F3',
          background: '#F5F5F5',
        },
      },
    },
  },
  defaults: {
    VBtn: {
      variant: 'elevated',
    },
    VCard: {
      elevation: 2,
    },
  },
})

const app = createApp(App)
app.use(router)
app.use(vuetify)
app.mount('#app')





