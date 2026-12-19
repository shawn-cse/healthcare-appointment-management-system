import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const backendPort = process.env.PORT || loadEnv(mode, '..', '').PORT || '5000';
  const backend = `http://localhost:${backendPort}`;
  return {
    plugins: [react()],
    server: {
      port: 8000,
      strictPort: true,
      proxy: Object.fromEntries(['/api', '/health', '/media', '/payments/callback/'].map((route) => [route, backend])),
    },
    preview: { port: 8000, strictPort: true },
  };
});
