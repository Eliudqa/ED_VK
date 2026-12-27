import { handleApiRequest } from '../server/api.js';
import { cleanupExpiredSessions } from '../server/auth.js';
import { initDatabase } from '../server/db.js';

for (const key of ['TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'LEADER_PASSWORD']) {
  if (!process.env[key]) throw new Error(`Falta la variable de entorno ${key}`);
}
process.env.SEED_DEMO ||= 'false';

const { db, paths } = initDatabase('/tmp/lecciones-vk');
cleanupExpiredSessions(db);

export default async function handler(req, res) {
  const url = new URL(req.url, `https://${req.headers.host}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  await handleApiRequest(req, res, url, { db, paths, showDemoHint: false });
}
