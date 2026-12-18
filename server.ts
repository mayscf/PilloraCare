import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();

  // Serve public Open Agentic Web JSON files with Access-Control-Allow-Origin: *
  app.use((req, res, next) => {
    if (req.path.endsWith('.json')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'pilloracare' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Prevent Vite HMR client WebSocket attempts when HMR is disabled
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send('export {};\n');
    });
    app.use(express.static(process.cwd(), { dotfiles: 'ignore' }));
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { dotfiles: 'ignore' }));
    app.get('*', (req, res) => {
      if (req.path.endsWith('.json') || req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PilloraCare static server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
