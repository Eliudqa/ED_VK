import crypto from 'node:crypto';

export const MAX_JSON_BYTES = 1024 * 1024; // 1 MB
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB (Vercel admite 4.5 MB por petición)

const CHURCH_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function normalizeChurchCode(raw) {
  return cleanText(raw, 24).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function generateChurchCode(length = 8) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CHURCH_CODE_ALPHABET[bytes[i] % CHURCH_CODE_ALPHABET.length];
  }
  return out;
}

export const LESSON_TEXT_FIELDS = [
  'tema',
  'objetivo',
  'versiculo_memoria',
  'bases_biblicas',
  'motivacion',
  'desarrollo',
  'conclusion',
  'evaluacion',
  'trabajo_manual',
  'ayudas_didacticas',
];

export const VALID_STATUSES = ['borrador', 'enviada', 'con_observaciones', 'aprobada'];

export const STATUS_LABELS = {
  borrador: 'Borrador',
  enviada: 'Enviada',
  con_observaciones: 'Con observaciones',
  aprobada: 'Aprobada',
};

export const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

export class HttpError extends Error {
  constructor(status, message, code = 'ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

export function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(new HttpError(413, 'El archivo o la solicitud es demasiado grande.', 'PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!aborted) resolve(Buffer.concat(chunks));
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

export async function readJsonBody(req) {
  const buf = await readRawBody(req, MAX_JSON_BYTES);
  if (!buf.length) return {};
  try {
    const parsed = JSON.parse(buf.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpError(400, 'Formato JSON inválido.', 'INVALID_JSON');
    }
    return parsed;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'No se pudo leer el contenido enviado.', 'INVALID_JSON');
  }
}

/**
 * Validates actual image binary signature (magic bytes).
 * Never trusts client-supplied Content-Type or extension alone.
 */
export function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  // WebP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

export function cleanText(value, maxLen = 20000) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') return String(value).slice(0, maxLen);
  // Normalize CRLF -> LF and strip null bytes
  return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\0/g, '').slice(0, maxLen);
}

export function parseIntId(raw) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

export function getSundaysOfYear(year = 2027) {
  const sundays = [];
  const d = new Date(Date.UTC(year, 0, 1));
  let index = 1;
  while (d.getUTCFullYear() === year) {
    if (d.getUTCDay() === 0) {
      const iso = d.toISOString().slice(0, 10);
      sundays.push({
        date: iso,
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
        weekIndex: index++,
      });
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return sundays;
}

export function isRequestSecure(req) {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  return Boolean(req.socket && req.socket.encrypted);
}

export function verifyCsrf(req) {
  const method = req.method;
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

  // Custom header check blocks cross-site form/simple requests
  const xhr = req.headers['x-requested-with'];
  if (xhr !== 'LeccionesVk') {
    throw new HttpError(403, 'Solicitud bloqueada por seguridad.', 'CSRF_CHECK_FAILED');
  }

  // Additional Origin check when provided by browser
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        throw new HttpError(403, 'Origen no autorizado.', 'INVALID_ORIGIN');
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(403, 'Origen inválido.', 'INVALID_ORIGIN');
    }
  }
}

export function safeFilename(name, fallback = 'foto') {
  const cleaned = cleanText(name, 120)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}
