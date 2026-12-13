import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  plugins: [solid()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    // HMR 开发服务器的端口；API 转发给 Bun.serve 后端（bun run editor）
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:7331',
    },
  },
});
