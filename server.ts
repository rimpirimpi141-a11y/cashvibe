/**
 * CashVibe — Full-Stack Server Runner (Mounts JavaScript Backend API & Vite Dev Server on Port 3000)
 */

import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './backend/api.js';
import { getDb } from './backend/db.js';

async function startServer() {
  // Initialize SQLite D1 schema, double-entry Chart of Accounts, and seed data
  getDb();

  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '10mb' }));
  app.use('/api/v1', apiRouter);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CashVibe server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
