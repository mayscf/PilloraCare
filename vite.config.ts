import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

function copyPublicAgentFiles() {
  const filesToCopy = [
    'agent-manifest.json',
    'pilloracare.network.json',
    'peers/community-pharmacy.network.json',
  ];
  return {
    name: 'copy-open-agentic-web-files',
    closeBundle() {
      const outDir = path.resolve(import.meta.dirname, 'dist');
      if (!fs.existsSync(outDir)) return;
      for (const file of filesToCopy) {
        const src = path.resolve(import.meta.dirname, file);
        const dest = path.resolve(outDir, file);
        if (fs.existsSync(src)) {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(src, dest);
        }
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [copyPublicAgentFiles()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      cors: true,
      headers: {
        'Access-Control-Allow-Origin': '*',
      },
      hmr: process.env.DISABLE_HMR !== 'true',
      ws: process.env.DISABLE_HMR === 'true' ? (false as const) : undefined,
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
