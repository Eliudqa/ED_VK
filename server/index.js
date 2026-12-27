import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupExpiredSessions } from './auth.js';
import { handleApiRequest } from './api.js';
import { createBackup, initDatabase, listBackups } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'data'));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const SHOW_DEMO_HINT = process.env.SHOW_DEMO_HINT !== undefined
  ? process.env.SHOW_DEMO_HINT === 'true'
  : process.env.NODE_ENV !== 'production';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const { db, paths } = initDatabase(DATA_DIR);

// Clean expired sessions on boot
cleanupExpiredSessions(db);

// Automatic backup on startup if none created in the last 12 hours
async function runScheduledBackup(reason = 'auto') {
  try {
    const existing = listBackups(paths.backupsDir);
    if (reason === 'boot' && existing.length > 0) {
      const lastMs = new Date(existing[0].created_at).getTime();
      if (Date.now() - lastMs < 12 * 60 * 60 * 1000) return;
    }
    const info = await createBackup(db, paths.backupsDir, reason);
    console.log(`[Lecciones Vk] Respaldo automático creado: ${info.filename}`);
  } catch (err) {
    console.error('[Lecciones Vk] Error al crear respaldo automático:', err);
  }
}

runScheduledBackup('boot');
const backupTimer = setInterval(() => {
  cleanupExpiredSessions(db);
  runScheduledBackup('auto');
}, 6 * 60 * 60 * 1000);
backupTimer.unref?.();

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
}

function serveStaticFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);

  let cacheControl = 'no-cache';
  if (ext === '.woff2') {
    cacheControl = 'public, max-age=604800';
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  applySecurityHeaders(res);

  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Solicitud inválida');
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    await handleApiRequest(req, res, url, { db, paths, showDemoHint: SHOW_DEMO_HINT });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Método no permitido');
    return;
  }

  // Safely resolve static file inside PUBLIC_DIR
  const safePath = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let candidate = path.join(PUBLIC_DIR, safePath);

  if (candidate.startsWith(PUBLIC_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    serveStaticFile(req, res, candidate);
    return;
  }

  // Do not SPA-fallback missing asset requests
  if (path.extname(url.pathname)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Archivo no encontrado');
    return;
  }

  // SPA fallback to index.html
  const indexHtml = path.join(PUBLIC_DIR, 'index.html');
  serveStaticFile(req, res, indexHtml);
});

server.listen(PORT, HOST, () => {
  console.log(`\n  Lecciones Vk listo en http://localhost:${PORT}`);
  console.log(`  Datos y respaldos: ${DATA_DIR}\n`);
});

function shutdown() {
  clearInterval(backupTimer);
  server.close(() => {
    try { db.close(); } catch { /* ignore */ }
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
