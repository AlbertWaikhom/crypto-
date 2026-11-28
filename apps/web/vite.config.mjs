import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@navrix/config': path.resolve(__dirname, '../../packages/config/src/index.ts'),
      '@navrix/types': path.resolve(__dirname, '../../packages/types/src/index.ts'),
      '@navrix/ui': path.resolve(__dirname, '../../packages/ui/src/index.tsx'),
      '@navrix/validation': path.resolve(__dirname, '../../packages/validation/src/index.ts'),
      'next/link': path.resolve(__dirname, './src/compat/Link.jsx'),
      'next/navigation': path.resolve(__dirname, './src/compat/navigation.js'),
      'next/image': path.resolve(__dirname, './src/compat/Image.jsx'),
      'next/font/google': path.resolve(__dirname, './src/compat/font.js'),
      'next/dynamic': path.resolve(__dirname, './src/compat/dynamic.jsx'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('lightweight-charts')) return 'vendor-market';
            if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts';
            if (id.includes('framer-motion')) return 'vendor-motion';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('@tanstack/react-query') || id.includes('zustand')) return 'vendor-state';
            if (id.includes('react-router-dom') || id.includes('react-dom') || id.includes('/react/')) {
              return 'vendor-react';
            }
          }
        },
      },
    },
  },
  define: {
    'process.env.NEXT_PUBLIC_API_URL': JSON.stringify('/api/v1'),
    'process.env.NEXT_PUBLIC_ADMIN_URL': JSON.stringify(''),
    'process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID': JSON.stringify(
      '581754029783-vlvs17urtfibu1jv4eiasipda4hel349.apps.googleusercontent.com',
    ),
    'process.env': {},
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    strictPort: true,
    allowedHosts: true,
  },
});
