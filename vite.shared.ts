import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const target = process.env.DINEFLOW_API_PROXY_TARGET;
const proxy = target ? { '/v1': { target, changeOrigin: true } } : undefined;

export default defineConfig({
  plugins: [react(), tailwind()],
  ...(proxy ? { server: { proxy }, preview: { proxy } } : {}),
});
