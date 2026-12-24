import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dbRouter } from './src/server/dbRouter.ts';
import { storageRouter } from './src/server/storageRouter.ts';
import { functionsRouter } from './src/server/functionsRouter.ts';
import { realtimeRouter } from './src/server/realtimeRouter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env['PORT'] || 3000);
  const isProd = process.env['NODE_ENV'] === 'production';

  app.set('trust proxy', 1);

  // JSON parser for API endpoints (storage upload uses raw middleware on its own route)
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/storage/') && req.path.includes('/upload/')) {
      next();
      return;
    }
    express.json({ limit: '50mb' })(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.use('/api', dbRouter);
  app.use('/api', storageRouter);
  app.use('/api', functionsRouter);
  app.use('/api', realtimeRouter);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`inKD server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
