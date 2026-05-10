<template>
  <v-app>
    <v-app-bar color="primary" density="comfortable" elevation="2">
      <v-app-bar-nav-icon>
        <v-icon>mdi-camera-iris</v-icon>
      </v-app-bar-nav-icon>
      <v-app-bar-title class="font-weight-bold">
        Image Processing System
      </v-app-bar-title>
      <v-spacer />
      <v-chip color="white" variant="tonal" size="small" class="me-3">
        <v-icon start size="small">mdi-server</v-icon>
        Backend: {{ backendUrl }}
      </v-chip>
    </v-app-bar>

    <v-main>
      <router-view />
    </v-main>
  </v-app>
</template>

<script setup>
import { computed } from 'vue'

const backendUrl = computed(() => {
  return import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api'
})
</script>





