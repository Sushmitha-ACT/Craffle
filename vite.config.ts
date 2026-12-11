import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    define: {
      'process.env.GOOGLE_MAPS_PLATFORM_KEY': JSON.stringify(process.env.GOOGLE_MAPS_PLATFORM_KEY || '')
    },
    resolve: {
      alias: {
        '@client': path.resolve(__dirname, './frontend'),
        '@server': path.resolve(__dirname, './backend'),
        '@shared': path.resolve(__dirname, './shared'),
      },
    },
    server: {
      // Allow localhost and Cloudflare Quick Tunnel HTTPS staging hosts while preserving host-header checks
      allowedHosts: [
        'localhost',
        '127.0.0.1',
        '.trycloudflare.com',
        ...(process.env.VITE_ALLOWED_HOSTS
          ? process.env.VITE_ALLOWED_HOSTS.split(',').map((h) => h.trim()).filter(Boolean)
          : [])
      ],
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {
        ignored: ['**/db.json', '**/dist/**']
      },
    },
  };
});
