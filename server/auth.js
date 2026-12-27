import crypto from 'node:crypto';
import { HttpError, isRequestSecure } from './helpers.js';

export const SESSION_COOKIE_NAME = 'vk_session';
const SESSION_DAYS = 180;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function createSession(db, userId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_MS);

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
     VALUES (?, ?, ?, ?)`
  ).run(tokenHash, userId, now.toISOString(), expiresAt.toISOString());

  const secure = isRequestSecure(req) ? '; Secure' : '';
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure}`;
  return { token, cookie, expiresAt };
}

export function clearSessionCookie(req) {
  const secure = isRequestSecure(req) ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
}

export function destroySession(db, req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function revokeUserSessions(db, userId) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

export function cleanupExpiredSessions(db) {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
}

export function getAuthenticatedUser(db, req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const tokenHash = hashToken(token);
  const row = db.prepare(
    `SELECT u.id, u.username, u.email, u.full_name, u.role, u.active, u.created_at, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  ).get(tokenHash);

  if (!row) return null;
  const expiresMs = new Date(row.expires_at).getTime();
  if (!row.active || expiresMs < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  // Sliding refresh: extend session if less than 150 days remain so users stay signed in
  if (expiresMs - Date.now() < 150 * 24 * 60 * 60 * 1000) {
    const nextExp = new Date(Date.now() + SESSION_MS).toISOString();
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(nextExp, tokenHash);
  }

  return {
    id: row.id,
    username: row.username,
    email: row.email || null,
    full_name: row.full_name,
    role: row.role,
    active: Boolean(row.active),
    created_at: row.created_at,
  };
}

export function requireAuth(db, req) {
  const user = getAuthenticatedUser(db, req);
  if (!user) {
    throw new HttpError(401, 'Tu sesión expiró. Inicia sesión nuevamente.', 'UNAUTHORIZED');
  }
  return user;
}

export function requireLeader(user) {
  if (!user || user.role !== 'lider') {
    throw new HttpError(403, 'Esta acción solo está permitida para la líder.', 'FORBIDDEN');
  }
}

export function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    email: user.email || null,
    full_name: user.full_name,
    role: user.role,
    active: Boolean(user.active),
    created_at: user.created_at,
  };
}

// Lightweight login rate limiter per IP + username
const loginAttempts = new Map();
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 10 * 60 * 1000;

export function checkLoginRateLimit(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now - entry.first > WINDOW_MS) {
    return;
  }
  if (entry.count >= MAX_ATTEMPTS) {
    throw new HttpError(429, 'Demasiados intentos fallidos. Espera unos minutos e intenta de nuevo.', 'RATE_LIMITED');
  }
}

export function recordLoginFailure(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now - entry.first > WINDOW_MS) {
    loginAttempts.set(key, { count: 1, first: now });
  } else {
    entry.count += 1;
  }
}

export function clearLoginFailure(key) {
  loginAttempts.delete(key);
}
