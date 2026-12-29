import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearLoginFailure,
  clearSessionCookie,
  checkLoginRateLimit,
  createSession,
  destroySession,
  getAuthenticatedUser,
  hashPassword,
  isAnyLeader,
  isLessonLeader,
  recordLoginFailure,
  requireAnyLeader,
  requireAuth,
  requireLeader,
  revokeUserSessions,
  sanitizeUser,
  verifyPassword,
} from './auth.js';
import { APP_YEAR, createBackup, listBackups } from './db.js';
import {
  HttpError,
  LESSON_TEXT_FIELDS,
  MAX_IMAGE_BYTES,
  MONTH_NAMES,
  STATUS_LABELS,
  VALID_STATUSES,
  cleanText,
  detectImageType,
  normalizeChurchCode,
  parseIntId,
  readJsonBody,
  readRawBody,
  safeFilename,
  sendJson,
  verifyCsrf,
  getSundaysOfYear,
} from './helpers.js';

function countPendingReview(db, churchId = null) {
  if (churchId) {
    return db.prepare(
      `SELECT COUNT(*) AS c
       FROM lessons l
       JOIN categories c ON c.id = l.category_id
       WHERE l.estado = 'enviada' AND c.church_id = ?`
    ).get(churchId).c;
  }
  return db.prepare("SELECT COUNT(*) AS c FROM lessons WHERE estado = 'enviada'").get().c;
}

function lessonHasContent(db, lesson) {
  const hasText = LESSON_TEXT_FIELDS.some((f) => (lesson[f] || '').trim().length > 0);
  if (hasText) return true;
  const photosCount = db.prepare('SELECT COUNT(*) AS c FROM lesson_photos WHERE lesson_id = ?').get(lesson.id).c;
  return photosCount > 0;
}

function assertCanViewLesson(user, lesson) {
  if (!lesson) throw new HttpError(404, 'La lección no existe.', 'NOT_FOUND');
  if (user.church_id && lesson.church_id && lesson.church_id !== user.church_id) {
    throw new HttpError(403, 'Esta lección pertenece a otra congregación.', 'FORBIDDEN');
  }
  if (isAnyLeader(user)) return;
  if (lesson.maestro_id !== null && lesson.maestro_id !== user.id) {
    throw new HttpError(403, 'No tienes permiso para ver esta lección.', 'FORBIDDEN');
  }
}

function assertCanEditLessonContent(user, lesson) {
  if (!lesson) throw new HttpError(404, 'La lección no existe.', 'NOT_FOUND');
  if (user.church_id && lesson.church_id && lesson.church_id !== user.church_id) {
    throw new HttpError(403, 'Esta lección pertenece a otra congregación.', 'FORBIDDEN');
  }
  if (user.role === 'lider_ed') {
    throw new HttpError(403, 'Tu cuenta no tiene permiso para hacer este cambio.', 'FORBIDDEN');
  }
  if (isLessonLeader(user)) return;
  if (lesson.maestro_id !== null && lesson.maestro_id !== user.id) {
    throw new HttpError(403, 'Solo puedes editar las lecciones que tienes asignadas.', 'FORBIDDEN');
  }
  if (lesson.estado === 'aprobada') {
    throw new HttpError(403, 'Esta lección ya fue aprobada y está en modo lectura.', 'LESSON_LOCKED');
  }
  if (lesson.estado === 'enviada') {
    throw new HttpError(403, 'Esta lección está en revisión. Espera la respuesta de la líder para editarla.', 'LESSON_IN_REVIEW');
  }
}

function formatLessonDetail(db, lessonId) {
  const lesson = db.prepare(
    `SELECT l.*,
            c.name AS category_name, c.slug AS category_slug, c.color AS category_color,
            m.full_name AS maestro_name, m.username AS maestro_username, m.active AS maestro_active,
            u.full_name AS updated_by_name
     FROM lessons l
     JOIN categories c ON c.id = l.category_id
     LEFT JOIN users m ON m.id = l.maestro_id
     LEFT JOIN users u ON u.id = l.updated_by_id
     WHERE l.id = ?`
  ).get(lessonId);

  if (!lesson) return null;

  const photos = db.prepare(
    `SELECT p.id, p.lesson_id, p.original_name, p.mime_type, p.size_bytes, p.created_at,
            u.full_name AS uploaded_by_name
     FROM lesson_photos p
     LEFT JOIN users u ON u.id = p.uploaded_by_id
     WHERE p.lesson_id = ?
     ORDER BY p.id ASC`
  ).all(lessonId).map((p) => ({
    ...p,
    url: `/api/photos/${p.id}`,
  }));

  const history = db.prepare(
    `SELECT h.id, h.from_status, h.to_status, h.note, h.created_at,
            u.full_name AS user_name, u.role AS user_role
     FROM status_history h
     LEFT JOIN users u ON u.id = h.user_id
     WHERE h.lesson_id = ?
     ORDER BY h.id DESC`
  ).all(lessonId);

  return {
    ...lesson,
    maestro_active: lesson.maestro_active === null ? null : Boolean(lesson.maestro_active),
    photos,
    history,
  };
}

function makeUniqueUsernameFromEmail(db, email) {
  const local = (email.split('@')[0] || 'maestro')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 24) || 'maestro';
  const base = local.length < 3 ? `${local}vk` : local;
  let candidate = base;
  let suffix = 2;
  while (db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(candidate)) {
    candidate = `${base.slice(0, 28)}${suffix++}`;
  }
  return candidate;
}

export async function handleApiRequest(req, res, url, ctx) {
  const { db, paths, showDemoHint } = ctx;
  const pathname = url.pathname;
  const method = req.method;

  try {
    // Public health check
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, year: APP_YEAR, time: new Date().toISOString() });
    }

    // CSRF protection on all mutating API endpoints
    verifyCsrf(req);

    // Current session info
    if (method === 'GET' && pathname === '/api/auth/me') {
      const user = getAuthenticatedUser(db, req);
      if (!user) {
        return sendJson(res, 200, {
          user: null,
          showDemoHint,
          pendingReviewCount: 0,
        });
      }
      const pendingReviewCount = isAnyLeader(user) ? countPendingReview(db, user.church_id) : 0;
      return sendJson(res, 200, {
        user: sanitizeUser(user),
        showDemoHint,
        pendingReviewCount,
        year: APP_YEAR,
      });
    }

    // Login (accepts username OR email)
    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const identifier = cleanText(body.username, 120).trim().toLowerCase();
      const password = typeof body.password === 'string' ? body.password : '';

      if (!identifier || !password) {
        throw new HttpError(400, 'Ingresa tu usuario (o correo) y contraseña.', 'MISSING_CREDENTIALS');
      }

      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
      const rateKey = `${ip}:${identifier}`;
      checkLoginRateLimit(rateKey);

      const user = db.prepare(
        `SELECT u.id, u.username, u.email, u.password_hash, u.full_name, u.role, u.active, u.church_id, u.created_at,
                ch.slug AS church_slug, ch.name AS church_name, ch.full_name AS church_full_name
         FROM users u
         LEFT JOIN churches ch ON ch.id = u.church_id
         WHERE LOWER(u.username) = ? OR (u.email IS NOT NULL AND LOWER(u.email) = ?)`
      ).get(identifier, identifier);

      if (!user || !verifyPassword(password, user.password_hash)) {
        recordLoginFailure(rateKey);
        throw new HttpError(401, 'Usuario o contraseña incorrectos.', 'INVALID_CREDENTIALS');
      }

      if (!user.active) {
        throw new HttpError(403, 'Esta cuenta está desactivada. Comunícate con la líder.', 'ACCOUNT_DISABLED');
      }

      clearLoginFailure(rateKey);
      const session = createSession(db, user.id, req);
      const pendingReviewCount = isAnyLeader(user) ? countPendingReview(db, user.church_id) : 0;

      return sendJson(
        res,
        200,
        { user: sanitizeUser(user), pendingReviewCount, year: APP_YEAR },
        { 'Set-Cookie': session.cookie }
      );
    }

    // Self-registration for teachers (requires valid 8-char church code; always role = 'maestro')
    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await readJsonBody(req);
      const churchCode = normalizeChurchCode(body.church_code);
      const fullName = cleanText(body.full_name, 100).trim();
      const rawUsername = cleanText(body.username, 50).trim().toLowerCase();
      const rawEmail = cleanText(body.email, 120).trim().toLowerCase();
      const password = typeof body.password === 'string' ? body.password : '';
      const confirmPassword = typeof body.confirm_password === 'string' ? body.confirm_password : null;

      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
      const regRateKey = `reg:${ip}`;
      checkLoginRateLimit(regRateKey);

      if (!/^[A-Z0-9]{8}$/.test(churchCode)) {
        recordLoginFailure(regRateKey);
        throw new HttpError(400, 'Congregación no encontrada. Ingresa el código válido de 8 caracteres.', 'CHURCH_NOT_FOUND');
      }

      const church = db.prepare(
        'SELECT id, slug, name, full_name, active FROM churches WHERE UPPER(code) = ? AND active = 1'
      ).get(churchCode);
      if (!church) {
        recordLoginFailure(regRateKey);
        throw new HttpError(403, 'Congregación no encontrada. Verifica el código con tu líder.', 'CHURCH_NOT_FOUND');
      }
      clearLoginFailure(regRateKey);

      if (fullName.length < 2) {
        throw new HttpError(400, 'Escribe tu nombre completo.');
      }
      if (password.length < 6) {
        throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres.');
      }
      if (confirmPassword !== null && password !== confirmPassword) {
        throw new HttpError(400, 'Las contraseñas no coinciden.');
      }

      let email = null;
      if (rawEmail) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
          throw new HttpError(400, 'El correo electrónico no es válido.');
        }
        email = rawEmail;
        if (db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email)) {
          throw new HttpError(409, 'Ya existe una cuenta con ese correo. Inicia sesión.');
        }
      }

      let username = rawUsername;
      if (!username && email) {
        username = makeUniqueUsernameFromEmail(db, email);
      }
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
        throw new HttpError(400, 'El usuario debe tener entre 3 y 32 caracteres (solo minúsculas, números, punto o guion).');
      }
      if (db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(username)) {
        throw new HttpError(409, 'Ese nombre de usuario ya está ocupado. Elige otro.');
      }

      const now = new Date().toISOString();
      const info = db.prepare(
        `INSERT INTO users (username, email, password_hash, full_name, role, active, church_id, created_at)
         VALUES (?, ?, ?, ?, 'maestro', 1, ?, ?)`
      ).run(username, email, hashPassword(password), fullName, church.id, now);

      const newUser = {
        id: Number(info.lastInsertRowid),
        username,
        email,
        full_name: fullName,
        role: 'maestro',
        active: true,
        church_id: church.id,
        church_slug: church.slug,
        church_name: church.name,
        church_full_name: church.full_name,
        created_at: now,
      };
      const session = createSession(db, newUser.id, req);

      return sendJson(
        res,
        201,
        { user: sanitizeUser(newUser), pendingReviewCount: 0, year: APP_YEAR },
        { 'Set-Cookie': session.cookie }
      );
    }

    // Logout
    if (method === 'POST' && pathname === '/api/auth/logout') {
      destroySession(db, req);
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie(req) });
    }

    // Everything below requires authentication
    const user = requireAuth(db, req);

    // Change own password
    if (method === 'POST' && pathname === '/api/auth/password') {
      const body = await readJsonBody(req);
      const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

      if (newPassword.length < 6) {
        throw new HttpError(400, 'La nueva contraseña debe tener al menos 6 caracteres.', 'WEAK_PASSWORD');
      }

      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
      if (!row || !verifyPassword(currentPassword, row.password_hash)) {
        throw new HttpError(400, 'La contraseña actual no coincide.', 'INVALID_PASSWORD');
      }

      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
      return sendJson(res, 200, { ok: true });
    }

    // Church permanent code (read-only, visible only to leaders: lider & lider_ed)
    if (method === 'GET' && pathname === '/api/church') {
      requireAnyLeader(user);
      const church = db.prepare(
        'SELECT id, slug, name, full_name, code, active, created_at FROM churches WHERE id = ?'
      ).get(user.church_id);
      if (!church) throw new HttpError(404, 'Congregación no encontrada.');
      return sendJson(res, 200, { church: { ...church, active: Boolean(church.active) } });
    }

    if (method === 'POST' && pathname === '/api/categories') {
      requireLeader(user);
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim().slice(0, 60);
      if (!name) throw new HttpError(400, 'Escribe el nombre de la clase.');
      if (db.prepare('SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND church_id = ?').get(name, user.church_id)) {
        throw new HttpError(409, 'Ya existe una clase con ese nombre.');
      }
      const info = db.prepare('INSERT INTO categories (slug, name, description, color, sort_order, church_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(`clase-${Date.now()}`, name, String(body.description || '').trim().slice(0, 120), '#0F766E', 100, user.church_id);
      const now = new Date().toISOString();
      const sundays = getSundaysOfYear(2027);
      const rows = sundays.map((s) => [Number(info.lastInsertRowid), 2027, s.month, s.date, s.weekIndex, now]);
      db.prepare(
        `INSERT INTO lessons (category_id, year, month, sunday_date, week_index, updated_at)
         VALUES ${rows.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`
      ).run(...rows.flat());
      return sendJson(res, 201, { ok: true });
    }

    // Categories / Classes summary (Screen 2)
    if (method === 'GET' && pathname === '/api/categories') {
      const isLeader = isAnyLeader(user);
      const rows = isLeader
        ? db.prepare(
            `SELECT c.id, c.slug, c.name, c.description, c.color, c.sort_order,
                    COUNT(l.id) AS total,
                    SUM(CASE WHEN l.estado = 'aprobada' THEN 1 ELSE 0 END) AS aprobadas,
                    SUM(CASE WHEN l.estado = 'enviada' THEN 1 ELSE 0 END) AS enviadas,
                    SUM(CASE WHEN l.estado = 'con_observaciones' THEN 1 ELSE 0 END) AS con_observaciones,
                    SUM(CASE WHEN l.estado = 'borrador' THEN 1 ELSE 0 END) AS borrador,
                    SUM(CASE WHEN l.maestro_id IS NULL THEN 1 ELSE 0 END) AS sin_asignar
             FROM categories c
             LEFT JOIN lessons l ON l.category_id = c.id
             WHERE c.church_id = ?
             GROUP BY c.id
             ORDER BY c.sort_order ASC`
          ).all(user.church_id)
        : db.prepare(
            `SELECT c.id, c.slug, c.name, c.description, c.color, c.sort_order,
                    COUNT(l.id) AS total,
                    SUM(CASE WHEN l.estado = 'aprobada' THEN 1 ELSE 0 END) AS aprobadas,
                    SUM(CASE WHEN l.estado = 'enviada' THEN 1 ELSE 0 END) AS enviadas,
                    SUM(CASE WHEN l.estado = 'con_observaciones' THEN 1 ELSE 0 END) AS con_observaciones,
                    SUM(CASE WHEN l.estado = 'borrador' THEN 1 ELSE 0 END) AS borrador
             FROM categories c
             JOIN lessons l ON l.category_id = c.id AND (l.maestro_id = ? OR l.maestro_id IS NULL)
             WHERE c.church_id = ?
             GROUP BY c.id
             ORDER BY c.sort_order ASC`
          ).all(user.id, user.church_id);

      const categories = rows.map((r) => ({
        ...r,
        total: Number(r.total || 0),
        aprobadas: Number(r.aprobadas || 0),
        enviadas: Number(r.enviadas || 0),
        con_observaciones: Number(r.con_observaciones || 0),
        borrador: Number(r.borrador || 0),
        pendientes: Number(r.total || 0) - Number(r.aprobadas || 0),
        sin_asignar: isLeader ? Number(r.sin_asignar || 0) : undefined,
      }));

      // Next upcoming lesson for quick access
      const todayIso = new Date().toISOString().slice(0, 10);
      const nextLesson = isLeader
        ? db.prepare(
            `SELECT l.id, l.sunday_date, l.tema, l.estado, c.name AS category_name, c.color AS category_color
             FROM lessons l
             JOIN categories c ON c.id = l.category_id
             WHERE c.church_id = ? AND l.sunday_date >= ? AND l.estado = 'enviada'
             ORDER BY l.sunday_date ASC, c.sort_order ASC
             LIMIT 1`
          ).get(user.church_id, todayIso)
        : db.prepare(
            `SELECT l.id, l.sunday_date, l.tema, l.estado, c.name AS category_name, c.color AS category_color
             FROM lessons l
             JOIN categories c ON c.id = l.category_id
             WHERE c.church_id = ? AND (l.maestro_id = ? OR l.maestro_id IS NULL) AND l.estado != 'aprobada'
             ORDER BY CASE WHEN l.estado = 'con_observaciones' THEN 0 ELSE 1 END, l.sunday_date ASC
             LIMIT 1`
          ).get(user.church_id, user.id);

      return sendJson(res, 200, {
        year: APP_YEAR,
        categories,
        nextLesson: nextLesson || null,
        pendingReviewCount: isLeader ? countPendingReview(db, user.church_id) : 0,
      });
    }

    // Months of a category (Screen 3)
    const monthsMatch = pathname.match(/^\/api\/categories\/(\d+)\/months$/);
    if (method === 'GET' && monthsMatch) {
      const catId = parseIntId(monthsMatch[1]);
      if (!catId) throw new HttpError(400, 'Categoría inválida.');

      const category = db.prepare('SELECT * FROM categories WHERE id = ? AND church_id = ?').get(catId, user.church_id);
      if (!category) throw new HttpError(404, 'Categoría no encontrada.');

      const isLeader = isAnyLeader(user);
      if (!isLeader) {
        const assignedCount = db.prepare(
          'SELECT COUNT(*) AS c FROM lessons WHERE category_id = ? AND (maestro_id = ? OR maestro_id IS NULL)'
        ).get(catId, user.id).c;
        if (assignedCount === 0) {
          throw new HttpError(403, 'No tienes lecciones asignadas en esta clase.', 'FORBIDDEN');
        }
      }

      const rows = isLeader
        ? db.prepare(
            `SELECT month,
                    COUNT(*) AS total,
                    SUM(CASE WHEN estado = 'aprobada' THEN 1 ELSE 0 END) AS aprobadas,
                    SUM(CASE WHEN estado = 'enviada' THEN 1 ELSE 0 END) AS enviadas,
                    SUM(CASE WHEN estado = 'con_observaciones' THEN 1 ELSE 0 END) AS con_observaciones,
                    SUM(CASE WHEN estado = 'borrador' THEN 1 ELSE 0 END) AS borrador
             FROM lessons
             WHERE category_id = ?
             GROUP BY month
             ORDER BY month ASC`
          ).all(catId)
        : db.prepare(
            `SELECT month,
                    COUNT(*) AS total,
                    SUM(CASE WHEN estado = 'aprobada' THEN 1 ELSE 0 END) AS aprobadas,
                    SUM(CASE WHEN estado = 'enviada' THEN 1 ELSE 0 END) AS enviadas,
                    SUM(CASE WHEN estado = 'con_observaciones' THEN 1 ELSE 0 END) AS con_observaciones,
                    SUM(CASE WHEN estado = 'borrador' THEN 1 ELSE 0 END) AS borrador
             FROM lessons
             WHERE category_id = ? AND (maestro_id = ? OR maestro_id IS NULL)
             GROUP BY month
             ORDER BY month ASC`
          ).all(catId, user.id);

      const months = rows.map((r) => ({
        month: r.month,
        name: MONTH_NAMES[r.month - 1],
        total: Number(r.total || 0),
        aprobadas: Number(r.aprobadas || 0),
        enviadas: Number(r.enviadas || 0),
        con_observaciones: Number(r.con_observaciones || 0),
        borrador: Number(r.borrador || 0),
        pendientes: Number(r.total || 0) - Number(r.aprobadas || 0),
      }));

      return sendJson(res, 200, { category, year: APP_YEAR, months });
    }

    // Sundays of a category/month (Screen 4)
    const sundaysMatch = pathname.match(/^\/api\/categories\/(\d+)\/months\/(\d+)\/lessons$/);
    if (method === 'GET' && sundaysMatch) {
      const catId = parseIntId(sundaysMatch[1]);
      const month = parseIntId(sundaysMatch[2]);
      if (!catId || !month || month > 12) throw new HttpError(400, 'Parámetros inválidos.');

      const category = db.prepare('SELECT * FROM categories WHERE id = ? AND church_id = ?').get(catId, user.church_id);
      if (!category) throw new HttpError(404, 'Clase no encontrada.');

      const isLeader = isAnyLeader(user);
      const lessons = isLeader
        ? db.prepare(
            `SELECT l.id, l.category_id, l.month, l.sunday_date, l.week_index, l.tema, l.estado,
                    l.maestro_id, m.full_name AS maestro_name,
                    (SELECT COUNT(*) FROM lesson_photos p WHERE p.lesson_id = l.id) AS photos_count,
                    CASE WHEN TRIM(l.observaciones_lider) != '' THEN 1 ELSE 0 END AS has_observations,
                    l.updated_at
             FROM lessons l
             LEFT JOIN users m ON m.id = l.maestro_id
             WHERE l.category_id = ? AND l.month = ?
             ORDER BY l.sunday_date ASC`
          ).all(catId, month)
        : db.prepare(
            `SELECT l.id, l.category_id, l.month, l.sunday_date, l.week_index, l.tema, l.estado,
                    l.maestro_id, m.full_name AS maestro_name,
                    (SELECT COUNT(*) FROM lesson_photos p WHERE p.lesson_id = l.id) AS photos_count,
                    CASE WHEN TRIM(l.observaciones_lider) != '' THEN 1 ELSE 0 END AS has_observations,
                    l.updated_at
             FROM lessons l
             LEFT JOIN users m ON m.id = l.maestro_id
             WHERE l.category_id = ? AND l.month = ? AND (l.maestro_id = ? OR l.maestro_id IS NULL)
             ORDER BY l.sunday_date ASC`
          ).all(catId, month, user.id);

      if (!isLeader && lessons.length === 0) {
        throw new HttpError(403, 'No tienes domingos asignados en este mes.', 'FORBIDDEN');
      }

      return sendJson(res, 200, {
        category,
        year: APP_YEAR,
        month,
        monthName: MONTH_NAMES[month - 1],
        lessons: lessons.map((l) => ({
          ...l,
          photos_count: Number(l.photos_count || 0),
          has_observations: Boolean(l.has_observations),
        })),
      });
    }

    // Lesson detail (Screen 5)
    const lessonMatch = pathname.match(/^\/api\/lessons\/(\d+)$/);
    if (method === 'GET' && lessonMatch) {
      const lessonId = parseIntId(lessonMatch[1]);
      if (!lessonId) throw new HttpError(400, 'ID de lección inválido.');

      const raw = db.prepare(
        `SELECT l.id, l.maestro_id, c.church_id
         FROM lessons l
         JOIN categories c ON c.id = l.category_id
         WHERE l.id = ?`
      ).get(lessonId);
      assertCanViewLesson(user, raw);

      const lesson = formatLessonDetail(db, lessonId);
      const teachers = isLessonLeader(user)
        ? db.prepare("SELECT id, full_name, username, active FROM users WHERE role = 'maestro' AND church_id = ? ORDER BY active DESC, full_name ASC").all(user.church_id)
            .map((t) => ({ ...t, active: Boolean(t.active) }))
        : undefined;

      return sendJson(res, 200, {
        lesson,
        teachers,
        pendingReviewCount: isAnyLeader(user) ? countPendingReview(db, user.church_id) : 0,
      });
    }

    // Update lesson fields
    if (method === 'PUT' && lessonMatch) {
      const lessonId = parseIntId(lessonMatch[1]);
      if (!lessonId) throw new HttpError(400, 'ID de lección inválido.');

      const existing = db.prepare(
        `SELECT l.*, c.church_id
         FROM lessons l
         JOIN categories c ON c.id = l.category_id
         WHERE l.id = ?`
      ).get(lessonId);
      assertCanEditLessonContent(user, existing);

      const body = await readJsonBody(req);
      const updates = {};
      for (const field of LESSON_TEXT_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
          updates[field] = cleanText(body[field], 20000);
        } else {
          updates[field] = existing[field];
        }
      }

      // Only leader may update observaciones_lider or maestro_id
      let observaciones = existing.observaciones_lider;
      let maestroId = existing.maestro_id;

      if (user.role === 'lider') {
        if (Object.prototype.hasOwnProperty.call(body, 'observaciones_lider')) {
          observaciones = cleanText(body.observaciones_lider, 10000);
        }
        if (Object.prototype.hasOwnProperty.call(body, 'maestro_id')) {
          if (body.maestro_id === null || body.maestro_id === '') {
            maestroId = null;
          } else {
            const parsedM = parseIntId(body.maestro_id);
            if (!parsedM) throw new HttpError(400, 'Maestro inválido.');
            const mRow = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'maestro'").get(parsedM);
            if (!mRow) throw new HttpError(404, 'El maestro seleccionado no existe.');
            maestroId = parsedM;
          }
        }
      }

      if (user.role === 'maestro' && !maestroId) maestroId = user.id;

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE lessons SET
          tema = ?, objetivo = ?, versiculo_memoria = ?, bases_biblicas = ?,
          motivacion = ?, desarrollo = ?, conclusion = ?, evaluacion = ?,
          trabajo_manual = ?, ayudas_didacticas = ?,
          observaciones_lider = ?, maestro_id = ?,
          updated_at = ?, updated_by_id = ?
         WHERE id = ?`
      ).run(
        updates.tema, updates.objetivo, updates.versiculo_memoria, updates.bases_biblicas,
        updates.motivacion, updates.desarrollo, updates.conclusion, updates.evaluacion,
        updates.trabajo_manual, updates.ayudas_didacticas,
        observaciones, maestroId,
        now, user.id,
        lessonId
      );

      return sendJson(res, 200, { lesson: formatLessonDetail(db, lessonId) });
    }

    // Submit lesson for review ("Enviar a revisión")
    const submitMatch = pathname.match(/^\/api\/lessons\/(\d+)\/submit$/);
    if (method === 'POST' && submitMatch) {
      const lessonId = parseIntId(submitMatch[1]);
      if (!lessonId) throw new HttpError(400, 'ID de lección inválido.');

      const existing = db.prepare(
        `SELECT l.*, c.church_id
         FROM lessons l
         JOIN categories c ON c.id = l.category_id
         WHERE l.id = ?`
      ).get(lessonId);
      assertCanEditLessonContent(user, existing);

      if (existing.estado === 'aprobada') {
        throw new HttpError(400, 'La lección ya está aprobada.');
      }
      if (!lessonHasContent(db, existing)) {
        throw new HttpError(400, 'Antes de enviar a revisión, escribe al menos un campo (ej. Tema) o sube una foto de la lección.', 'EMPTY_LESSON');
      }

      const body = await readJsonBody(req);
      const note = cleanText(body.note, 500).trim();
      const now = new Date().toISOString();

      db.exec('BEGIN');
      try {
        db.prepare(
          "UPDATE lessons SET estado = 'enviada', updated_at = ?, updated_by_id = ? WHERE id = ?"
        ).run(now, user.id, lessonId);

        db.prepare(
          `INSERT INTO status_history (lesson_id, from_status, to_status, user_id, note, created_at)
           VALUES (?, ?, 'enviada', ?, ?, ?)`
        ).run(lessonId, existing.estado, user.id, note || 'Enviada a revisión.', now);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      return sendJson(res, 200, {
        lesson: formatLessonDetail(db, lessonId),
        pendingReviewCount: user.role === 'lider' ? countPendingReview(db, user.church_id) : 0,
      });
    }

    // Leader review action (observe / approve / reopen)
    const reviewLessonMatch = pathname.match(/^\/api\/lessons\/(\d+)\/review$/);
    if (method === 'POST' && reviewLessonMatch) {
      requireLeader(user);
      const lessonId = parseIntId(reviewLessonMatch[1]);
      if (!lessonId) throw new HttpError(400, 'ID de lección inválido.');

      const existing = db.prepare(
        `SELECT l.*, c.church_id
         FROM lessons l
         JOIN categories c ON c.id = l.category_id
         WHERE l.id = ?`
      ).get(lessonId);
      if (!existing) throw new HttpError(404, 'La lección no existe.');
      if (user.church_id && existing.church_id !== user.church_id) {
        throw new HttpError(403, 'Esta lección pertenece a otra iglesia.');
      }

      const body = await readJsonBody(req);
      const action = cleanText(body.action, 40);
      const hasObs = Object.prototype.hasOwnProperty.call(body, 'observaciones_lider');
      const obs = hasObs ? cleanText(body.observaciones_lider, 10000) : existing.observaciones_lider;
      const note = cleanText(body.note, 500).trim();

      let nextStatus = existing.estado;
      let defaultNote = '';
      if (action === 'approve') {
        nextStatus = 'aprobada';
        defaultNote = 'Lección revisada y aprobada.';
      } else if (action === 'observe') {
        if (!obs.trim()) {
          throw new HttpError(400, 'Escribe las observaciones para que el maestro sepa qué corregir.', 'MISSING_OBSERVATIONS');
        }
        nextStatus = 'con_observaciones';
        defaultNote = obs.trim().slice(0, 240);
      } else if (action === 'reopen') {
        if (existing.estado !== 'aprobada') {
          throw new HttpError(400, 'Solo se pueden reabrir lecciones aprobadas.');
        }
        nextStatus = body.target === 'borrador' ? 'borrador' : 'con_observaciones';
        defaultNote = 'Lección reabierta por la líder.';
      } else {
        throw new HttpError(400, 'Acción de revisión inválida.');
      }

      const now = new Date().toISOString();
      db.exec('BEGIN');
      try {
        db.prepare(
          `UPDATE lessons SET estado = ?, observaciones_lider = ?, updated_at = ?, updated_by_id = ?
           WHERE id = ?`
        ).run(nextStatus, obs, now, user.id, lessonId);

        db.prepare(
          `INSERT INTO status_history (lesson_id, from_status, to_status, user_id, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(lessonId, existing.estado, nextStatus, user.id, note || defaultNote, now);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      return sendJson(res, 200, {
        lesson: formatLessonDetail(db, lessonId),
        pendingReviewCount: countPendingReview(db, user.church_id),
      });
    }

    // Upload lesson photo (binary body)
    const uploadPhotoMatch = pathname.match(/^\/api\/lessons\/(\d+)\/photos$/);
    if (method === 'POST' && uploadPhotoMatch) {
      const lessonId = parseIntId(uploadPhotoMatch[1]);
      if (!lessonId) throw new HttpError(400, 'ID de lección inválido.');

      const existing = db.prepare(
        `SELECT l.id, l.maestro_id, l.estado, c.church_id
         FROM lessons l
         JOIN categories c ON c.id = l.category_id
         WHERE l.id = ?`
      ).get(lessonId);
      assertCanEditLessonContent(user, existing);

      const buf = await readRawBody(req, MAX_IMAGE_BYTES);
      const detected = detectImageType(buf);
      if (!detected) {
        throw new HttpError(400, 'El archivo debe ser una imagen válida (JPG, PNG o WebP).', 'INVALID_IMAGE');
      }

      const rawName = req.headers['x-file-name']
        ? decodeURIComponent(String(req.headers['x-file-name']))
        : `foto.${detected.ext}`;
      const originalName = safeFilename(rawName, `foto.${detected.ext}`);
      const storageName = `${crypto.randomUUID()}.${detected.ext}`;
      if (user.role === 'maestro') db.prepare('UPDATE lessons SET maestro_id = COALESCE(maestro_id, ?) WHERE id = ?').run(user.id, lessonId);
      db.prepare('INSERT INTO photo_blobs (storage_name, data) VALUES (?, ?)').run(storageName, buf);
      const now = new Date().toISOString();

      try {
        const info = db.prepare(
          `INSERT INTO lesson_photos (lesson_id, storage_name, original_name, mime_type, size_bytes, uploaded_by_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(lessonId, storageName, originalName, detected.mime, buf.length, user.id, now);

        db.prepare('UPDATE lessons SET updated_at = ?, updated_by_id = ? WHERE id = ?').run(now, user.id, lessonId);

        const photoId = Number(info.lastInsertRowid);
        return sendJson(res, 201, {
          photo: {
            id: photoId,
            lesson_id: lessonId,
            original_name: originalName,
            mime_type: detected.mime,
            size_bytes: buf.length,
            created_at: now,
            uploaded_by_name: user.full_name,
            url: `/api/photos/${photoId}`,
          },
        });
      } catch (err) {
        db.prepare('DELETE FROM photo_blobs WHERE storage_name = ?').run(storageName);
        throw err;
      }
    }

    // Serve / Delete photo (authorized!)
    const photoMatch = pathname.match(/^\/api\/photos\/(\d+)$/);
    if (photoMatch) {
      const photoId = parseIntId(photoMatch[1]);
      if (!photoId) throw new HttpError(400, 'ID de foto inválido.');

      const photo = db.prepare(
        `SELECT p.*, l.maestro_id, l.estado, c.church_id
         FROM lesson_photos p
         JOIN lessons l ON l.id = p.lesson_id
         JOIN categories c ON c.id = l.category_id
         WHERE p.id = ?`
      ).get(photoId);

      if (!photo) throw new HttpError(404, 'Foto no encontrada.');

      if (method === 'GET') {
        assertCanViewLesson(user, photo);
        const blob = db.prepare('SELECT data FROM photo_blobs WHERE storage_name = ?').get(photo.storage_name);
        if (!blob) throw new HttpError(404, 'Archivo de imagen no encontrado.');
        const bytes = Buffer.from(blob.data);
        res.writeHead(200, {
          'Content-Type': photo.mime_type,
          'Content-Length': bytes.length,
          'Cache-Control': 'private, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': `inline; filename="${safeFilename(photo.original_name, 'foto')}"`,
        });
        res.end(bytes);
        return;
      }

      if (method === 'DELETE') {
        assertCanEditLessonContent(user, photo);
        db.prepare('DELETE FROM lesson_photos WHERE id = ?').run(photoId);
        db.prepare('UPDATE lessons SET updated_at = ?, updated_by_id = ? WHERE id = ?')
          .run(new Date().toISOString(), user.id, photo.lesson_id);
        db.prepare('DELETE FROM photo_blobs WHERE storage_name = ?').run(photo.storage_name);
        return sendJson(res, 200, { ok: true });
      }
    }

    // Review Panel (Screen 6 — Leader & Líder ED read-only)
    if (method === 'GET' && pathname === '/api/review') {
      requireAnyLeader(user);

      const estadoParam = url.searchParams.get('estado') || 'enviada';
      const categoryId = parseIntId(url.searchParams.get('category_id'));
      const maestroId = parseIntId(url.searchParams.get('maestro_id'));

      const where = ['c.church_id = ?'];
      const params = [user.church_id];

      if (estadoParam !== 'todas') {
        if (!VALID_STATUSES.includes(estadoParam)) {
          throw new HttpError(400, 'Estado inválido.');
        }
        where.push('l.estado = ?');
        params.push(estadoParam);
      }
      if (categoryId) {
        where.push('l.category_id = ?');
        params.push(categoryId);
      }
      if (maestroId) {
        where.push('(l.maestro_id = ? OR l.maestro_id IS NULL)');
        params.push(maestroId);
      }

      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const lessons = db.prepare(
        `SELECT l.id, l.category_id, l.month, l.sunday_date, l.tema, l.estado,
                l.updated_at, l.maestro_id,
                c.name AS category_name, c.color AS category_color,
                m.full_name AS maestro_name,
                u.full_name AS updated_by_name,
                (SELECT COUNT(*) FROM lesson_photos p WHERE p.lesson_id = l.id) AS photos_count
         FROM lessons l
         JOIN categories c ON c.id = l.category_id
         LEFT JOIN users m ON m.id = l.maestro_id
         LEFT JOIN users u ON u.id = l.updated_by_id
         ${whereSql}
         ORDER BY l.sunday_date ASC, c.sort_order ASC`
      ).all(...params);

      const countsRow = db.prepare(
        `SELECT
           SUM(CASE WHEN l.estado = 'enviada' THEN 1 ELSE 0 END) AS enviada,
           SUM(CASE WHEN l.estado = 'con_observaciones' THEN 1 ELSE 0 END) AS con_observaciones,
           SUM(CASE WHEN l.estado = 'aprobada' THEN 1 ELSE 0 END) AS aprobada,
           SUM(CASE WHEN l.estado = 'borrador' THEN 1 ELSE 0 END) AS borrador
         FROM lessons l
         JOIN categories c ON c.id = l.category_id
         WHERE c.church_id = ?`
      ).get(user.church_id);

      const categories = db.prepare('SELECT id, name, color FROM categories WHERE church_id = ? ORDER BY sort_order ASC').all(user.church_id);
      const teachers = db.prepare("SELECT id, full_name, active FROM users WHERE role = 'maestro' AND church_id = ? ORDER BY full_name ASC").all(user.church_id)
        .map((t) => ({ ...t, active: Boolean(t.active) }));

      return sendJson(res, 200, {
        lessons: lessons.map((l) => ({ ...l, photos_count: Number(l.photos_count || 0) })),
        counts: {
          enviada: Number(countsRow.enviada || 0),
          con_observaciones: Number(countsRow.con_observaciones || 0),
          aprobada: Number(countsRow.aprobada || 0),
          borrador: Number(countsRow.borrador || 0),
        },
        categories,
        teachers,
      });
    }

    // Teachers management (Screen 7 — view for lider & lider_ed; mutations for lider only)
    if (method === 'GET' && pathname === '/api/teachers') {
      requireAnyLeader(user);
      const teachers = db.prepare(
        `SELECT u.id, u.username, u.full_name, u.active, u.created_at,
                COUNT(l.id) AS assigned_count,
                SUM(CASE WHEN l.estado = 'aprobada' THEN 1 ELSE 0 END) AS approved_count,
                SUM(CASE WHEN l.estado = 'enviada' THEN 1 ELSE 0 END) AS submitted_count,
                SUM(CASE WHEN l.estado = 'con_observaciones' THEN 1 ELSE 0 END) AS observed_count
         FROM users u
         LEFT JOIN lessons l ON l.maestro_id = u.id
         WHERE u.role = 'maestro' AND u.church_id = ?
         GROUP BY u.id
         ORDER BY u.active DESC, u.full_name ASC`
      ).all(user.church_id).map((t) => ({
        ...t,
        active: Boolean(t.active),
        assigned_count: Number(t.assigned_count || 0),
        approved_count: Number(t.approved_count || 0),
        submitted_count: Number(t.submitted_count || 0),
        observed_count: Number(t.observed_count || 0),
      }));

      const categories = db.prepare('SELECT id, name, color FROM categories WHERE church_id = ? ORDER BY sort_order ASC').all(user.church_id);
      return sendJson(res, 200, { teachers, categories, year: APP_YEAR });
    }

    if (method === 'POST' && pathname === '/api/teachers') {
      requireLeader(user);
      const body = await readJsonBody(req);
      const fullName = cleanText(body.full_name, 100).trim();
      const username = cleanText(body.username, 50).trim().toLowerCase();
      const password = typeof body.password === 'string' ? body.password : '';

      if (fullName.length < 2) throw new HttpError(400, 'Escribe el nombre completo del maestro.');
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
        throw new HttpError(400, 'El usuario debe tener entre 3 y 32 caracteres (solo letras minúsculas, números, punto o guion).');
      }
      if (password.length < 6) {
        throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres.');
      }

      const exists = db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(username);
      if (exists) throw new HttpError(409, 'Ya existe un usuario con ese nombre. Elige otro.');

      const now = new Date().toISOString();
      const info = db.prepare(
        `INSERT INTO users (username, password_hash, full_name, role, active, church_id, created_at)
         VALUES (?, ?, ?, 'maestro', 1, ?, ?)`
      ).run(username, hashPassword(password), fullName, user.church_id, now);

      return sendJson(res, 201, {
        teacher: {
          id: Number(info.lastInsertRowid),
          username,
          full_name: fullName,
          role: 'maestro',
          active: true,
          created_at: now,
          assigned_count: 0,
          approved_count: 0,
          submitted_count: 0,
          observed_count: 0,
        },
      });
    }

    const teacherMatch = pathname.match(/^\/api\/teachers\/(\d+)$/);
    if (method === 'PUT' && teacherMatch) {
      requireLeader(user);
      const teacherId = parseIntId(teacherMatch[1]);
      if (!teacherId) throw new HttpError(400, 'ID de maestro inválido.');

      const teacher = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'maestro' AND church_id = ?").get(teacherId, user.church_id);
      if (!teacher) throw new HttpError(404, 'Maestro no encontrado.');

      const body = await readJsonBody(req);
      const fullName = Object.prototype.hasOwnProperty.call(body, 'full_name')
        ? cleanText(body.full_name, 100).trim()
        : teacher.full_name;
      if (fullName.length < 2) throw new HttpError(400, 'El nombre no puede estar vacío.');

      const active = Object.prototype.hasOwnProperty.call(body, 'active')
        ? (body.active ? 1 : 0)
        : teacher.active;

      let passwordHash = teacher.password_hash;
      if (typeof body.new_password === 'string' && body.new_password.length > 0) {
        if (body.new_password.length < 6) {
          throw new HttpError(400, 'La nueva contraseña debe tener al menos 6 caracteres.');
        }
        passwordHash = hashPassword(body.new_password);
      }

      db.prepare(
        'UPDATE users SET full_name = ?, active = ?, password_hash = ? WHERE id = ?'
      ).run(fullName, active, passwordHash, teacherId);

      // Revoke sessions immediately when deactivated or password reset
      if (!active || passwordHash !== teacher.password_hash) {
        revokeUserSessions(db, teacherId);
      }

      return sendJson(res, 200, {
        teacher: {
          id: teacher.id,
          username: teacher.username,
          full_name: fullName,
          active: Boolean(active),
        },
      });
    }

    // Teacher assignments view (for bulk/individual Sunday assignment modal)
    const assignViewMatch = pathname.match(/^\/api\/teachers\/(\d+)\/assignments$/);
    if (method === 'GET' && assignViewMatch) {
      requireLeader(user);
      const teacherId = parseIntId(assignViewMatch[1]);
      if (!teacherId) throw new HttpError(400, 'ID de maestro inválido.');

      const categoryId = parseIntId(url.searchParams.get('category_id'));
      const month = parseIntId(url.searchParams.get('month'));

      const where = ['c.church_id = ?'];
      const params = [user.church_id];
      if (categoryId) {
        where.push('l.category_id = ?');
        params.push(categoryId);
      }
      if (month && month >= 1 && month <= 12) {
        where.push('l.month = ?');
        params.push(month);
      }
      const whereSql = `WHERE ${where.join(' AND ')}`;

      const lessons = db.prepare(
        `SELECT l.id, l.category_id, l.month, l.sunday_date, l.tema, l.estado, l.maestro_id,
                c.name AS category_name, c.color AS category_color,
                m.full_name AS maestro_name
         FROM lessons l
         JOIN categories c ON c.id = l.category_id
         LEFT JOIN users m ON m.id = l.maestro_id
         ${whereSql}
         ORDER BY c.sort_order ASC, l.sunday_date ASC`
      ).all(...params);

      return sendJson(res, 200, { lessons });
    }

    // Bulk/Individual Sunday assignment
    if (method === 'POST' && pathname === '/api/assignments') {
      requireLeader(user);
      const body = await readJsonBody(req);
      const maestroId = body.maestro_id === null || body.maestro_id === '' ? null : parseIntId(body.maestro_id);

      if (maestroId !== null) {
        const t = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'maestro' AND church_id = ?").get(maestroId, user.church_id);
        if (!t) throw new HttpError(404, 'El maestro no existe.');
      }

      const now = new Date().toISOString();
      let updated = 0;

      if (Array.isArray(body.lesson_ids) && body.lesson_ids.length > 0) {
        const ids = body.lesson_ids.map(parseIntId).filter(Boolean);
        if (!ids.length) throw new HttpError(400, 'No hay domingos válidos seleccionados.');
        const placeholders = ids.map(() => '?').join(',');
        const info = db.prepare(
          `UPDATE lessons SET maestro_id = ?, updated_at = ?, updated_by_id = ?
           WHERE id IN (${placeholders}) AND category_id IN (SELECT id FROM categories WHERE church_id = ?)`
        ).run(maestroId, now, user.id, ...ids, user.church_id);
        updated = Number(info.changes || 0);
      } else {
        const categoryId = parseIntId(body.category_id);
        if (!categoryId) throw new HttpError(400, 'Selecciona una categoría.');
        const catCheck = db.prepare('SELECT id FROM categories WHERE id = ? AND church_id = ?').get(categoryId, user.church_id);
        if (!catCheck) throw new HttpError(404, 'La categoría no pertenece a tu iglesia.');
        const months = Array.isArray(body.months)
          ? body.months.map(parseIntId).filter((m) => m && m >= 1 && m <= 12)
          : [];

        if (months.length > 0) {
          const placeholders = months.map(() => '?').join(',');
          const info = db.prepare(
            `UPDATE lessons SET maestro_id = ?, updated_at = ?, updated_by_id = ?
             WHERE category_id = ? AND month IN (${placeholders})`
          ).run(maestroId, now, user.id, categoryId, ...months);
          updated = Number(info.changes || 0);
        } else {
          const info = db.prepare(
            `UPDATE lessons SET maestro_id = ?, updated_at = ?, updated_by_id = ?
             WHERE category_id = ?`
          ).run(maestroId, now, user.id, categoryId);
          updated = Number(info.changes || 0);
        }
      }

      return sendJson(res, 200, { ok: true, updated });
    }

    // Backups management (Leader only)
    if (method === 'GET' && pathname === '/api/backups') {
      requireLeader(user);
      return sendJson(res, 200, { backups: listBackups(paths.backupsDir) });
    }

    if (method === 'POST' && pathname === '/api/backups') {
      requireLeader(user);
      if (paths.remote) throw new HttpError(501, 'Los respaldos se gestionan desde Turso.');
      const backup = await createBackup(db, paths.backupsDir, 'manual');
      return sendJson(res, 201, { backup, backups: listBackups(paths.backupsDir) });
    }

    const backupDownloadMatch = pathname.match(/^\/api\/backups\/(lecciones-vk-[a-zA-Z0-9_-]+\.sqlite)$/);
    if (method === 'GET' && backupDownloadMatch) {
      requireLeader(user);
      const filename = backupDownloadMatch[1];
      const filePath = path.join(paths.backupsDir, filename);
      if (!fs.existsSync(filePath)) throw new HttpError(404, 'Respaldo no encontrado.');
      const stat = fs.statSync(filePath);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': stat.size,
        'Content-Disposition': `attachment; filename="${filename}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    throw new HttpError(404, 'Ruta de API no encontrada.', 'NOT_FOUND');
  } catch (err) {
    if (err instanceof HttpError) {
      return sendJson(res, err.status, { error: err.message, code: err.code });
    }
    console.error('[Lecciones API Error]', err);
    return sendJson(res, 500, { error: 'Ocurrió un error interno en el servidor.', code: 'INTERNAL_ERROR' });
  }
}

export { STATUS_LABELS };
