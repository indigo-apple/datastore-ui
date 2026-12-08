import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 允许通过域名访问（外网只能走域名，Vite 默认只放行 localhost）
const allowedHosts = ['.zhwenxing.cn', 'localhost', '127.0.0.1']

// 把 /ds/* 反代到本机的 datastore-server。
// 这样浏览器只需访问 UI 这一个地址，API 走同源路径 /ds，不依赖额外端口和 CORS。
const proxy = {
  '/ds': {
    target: 'http://127.0.0.1:8099',
    changeOrigin: true,
    rewrite: (p: string) => p.replace(/^\/ds/, ''),
  },
}

export default defineConfig({
  plugins: [vue()],
  // 相对路径：产物既能放在站点根（5199），也能挂在别的服务的子路径（/dsui/）
  base: './',
  server: { host: '0.0.0.0', port: 5199, allowedHosts, proxy },
  preview: { host: '0.0.0.0', port: 5199, allowedHosts, proxy },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          'element-plus': ['element-plus', '@element-plus/icons-vue'],
          vue: ['vue', 'vue-router'],
        },
      },
    },
  },
})
