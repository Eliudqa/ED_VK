import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { hashPassword } from './auth.js';
import { getSundaysOfYear } from './helpers.js';

export const CATEGORIES_SEED = [
  {
    slug: 'escogidos-de-cristo',
    name: 'Escogidos de Cristo',
    description: 'Lecciones para jóvenes y preadolescentes',
    color: '#6D28D9',
    sort_order: 1,
  },
  {
    slug: 'corderitos',
    name: 'Corderitos',
    description: 'Primeros pasos en la fe',
    color: '#14B8A6',
    sort_order: 2,
  },
  {
    slug: 'luceritos',
    name: 'Luceritos',
    description: 'Aprendiendo a brillar con Jesús',
    color: '#F59E0B',
    sort_order: 3,
  },
  {
    slug: 'rayos-de-luz',
    name: 'Rayos de Luz',
    description: 'Creciendo en la Palabra',
    color: '#E11D84',
    sort_order: 4,
  },
  {
    slug: 'embajadores',
    name: 'Embajadores',
    description: 'Líderes y mensajeros de Cristo',
    color: '#0077FF',
    sort_order: 5,
  },
];

export const APP_YEAR = 2027;

export function getPaths(dataDir) {
  const uploadsDir = path.join(dataDir, 'uploads');
  const backupsDir = path.join(dataDir, 'backups');
  const dbPath = path.join(dataDir, 'lecciones-vk.sqlite');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });
  return { dataDir, uploadsDir, backupsDir, dbPath };
}

const remoteUrl = process.env.TURSO_DATABASE_URL;
const Libsql = remoteUrl ? (await import('libsql')).default : null;

export function initDatabase(dataDir) {
  const paths = getPaths(dataDir);
  const db = Libsql
    ? new Libsql(remoteUrl, { authToken: process.env.TURSO_AUTH_TOKEN })
    : new DatabaseSync(paths.dbPath);
  paths.remote = Boolean(Libsql);

  if (!Libsql) db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  if (!Libsql) db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('CREATE TABLE IF NOT EXISTS photo_blobs (storage_name TEXT PRIMARY KEY, data BLOB NOT NULL);');

  db.exec(`
    CREATE TABLE IF NOT EXISTS churches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      full_name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('lider', 'lider_ed', 'maestro')),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#1F5E5B',
      sort_order INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
      sunday_date TEXT NOT NULL,
      week_index INTEGER NOT NULL,
      maestro_id INTEGER NULL,
      estado TEXT NOT NULL DEFAULT 'borrador'
        CHECK (estado IN ('borrador', 'enviada', 'con_observaciones', 'aprobada')),
      tema TEXT NOT NULL DEFAULT '',
      objetivo TEXT NOT NULL DEFAULT '',
      versiculo_memoria TEXT NOT NULL DEFAULT '',
      bases_biblicas TEXT NOT NULL DEFAULT '',
      motivacion TEXT NOT NULL DEFAULT '',
      desarrollo TEXT NOT NULL DEFAULT '',
      conclusion TEXT NOT NULL DEFAULT '',
      evaluacion TEXT NOT NULL DEFAULT '',
      trabajo_manual TEXT NOT NULL DEFAULT '',
      ayudas_didacticas TEXT NOT NULL DEFAULT '',
      observaciones_lider TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      updated_by_id INTEGER NULL,
      UNIQUE (category_id, sunday_date),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE,
      FOREIGN KEY (maestro_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (updated_by_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS lesson_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lesson_id INTEGER NOT NULL,
      storage_name TEXT NOT NULL UNIQUE,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      uploaded_by_id INTEGER NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
      FOREIGN KEY (uploaded_by_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lesson_id INTEGER NOT NULL,
      from_status TEXT NULL,
      to_status TEXT NOT NULL,
      user_id INTEGER NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_lessons_cat_month ON lessons(category_id, month);
    CREATE INDEX IF NOT EXISTS idx_lessons_maestro ON lessons(maestro_id);
    CREATE INDEX IF NOT EXISTS idx_lessons_estado ON lessons(estado);
    CREATE INDEX IF NOT EXISTS idx_photos_lesson ON lesson_photos(lesson_id);
    CREATE INDEX IF NOT EXISTS idx_history_lesson ON status_history(lesson_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  `);

  // Idempotent migration: add Google/email columns to existing DBs
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('email')) {
    db.exec('ALTER TABLE users ADD COLUMN email TEXT NULL;');
  }
  if (!userCols.includes('google_sub')) {
    db.exec('ALTER TABLE users ADD COLUMN google_sub TEXT NULL;');
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL;');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL;');

  const now = new Date().toISOString();

  // Seed default church: IPUC Villa Katanga (idempotent)
  const defaultChurchCode = (process.env.DEFAULT_CHURCH_CODE || 'VK7M4P9R').trim().toUpperCase();
  db.prepare(
    `INSERT OR IGNORE INTO churches (slug, name, full_name, code, active, created_at)
     VALUES ('villa-katanga', 'Villa Katanga', 'IPUC Villa Katanga', ?, 1, ?)`
  ).run(defaultChurchCode, now);
  const defaultChurch = db.prepare("SELECT id, slug, name, full_name, code FROM churches WHERE slug = 'villa-katanga'").get();
  const defaultChurchId = defaultChurch.id;

  // Idempotent migration: add church_id to users & categories and backfill existing rows
  const userColsAfter = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userColsAfter.includes('church_id')) {
    db.exec('ALTER TABLE users ADD COLUMN church_id INTEGER NULL;');
  }
  db.prepare('UPDATE users SET church_id = ? WHERE church_id IS NULL').run(defaultChurchId);

  const catCols = db.prepare('PRAGMA table_info(categories)').all().map((c) => c.name);
  if (!catCols.includes('church_id')) {
    db.exec('ALTER TABLE categories ADD COLUMN church_id INTEGER NULL;');
  }
  db.prepare('UPDATE categories SET church_id = ? WHERE church_id IS NULL').run(defaultChurchId);

  // Idempotent migration: widen users.role CHECK constraint to allow 'lider_ed'
  const usersTableSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get()?.sql || '';
  if (usersTableSql && !usersTableSql.includes('lider_ed')) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('lider', 'lider_ed', 'maestro')),
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        email TEXT NULL,
        google_sub TEXT NULL,
        church_id INTEGER NULL
      );
    `);
    db.exec(`
      INSERT INTO users_new (id, username, password_hash, full_name, role, active, created_at, email, google_sub, church_id)
      SELECT id, username, password_hash, full_name, role, active, created_at, email, google_sub, church_id FROM users;
    `);
    db.exec('DROP TABLE users;');
    db.exec('ALTER TABLE users_new RENAME TO users;');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL;');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL;');
    db.exec('PRAGMA foreign_keys = ON;');
    console.log('[Lecciones 2027] Tabla users migrada para soportar rol lider_ed.');
  }

  // Seed categories (idempotent) & ensure characteristic class colors stay in sync
  const insertCat = db.prepare(
    `INSERT OR IGNORE INTO categories (slug, name, description, color, sort_order, church_id)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const updateCatColor = db.prepare('UPDATE categories SET color = ? WHERE slug = ? AND color != ?');
  for (const cat of CATEGORIES_SEED) {
    insertCat.run(cat.slug, cat.name, cat.description, cat.color, cat.sort_order, defaultChurchId);
    updateCatColor.run(cat.color, cat.slug, cat.color);
  }

  // Seed all 52 Sundays of 2027 x 5 categories = 260 lessons (idempotent)
  const categories = db.prepare('SELECT id, slug FROM categories ORDER BY sort_order').all();
  const sundays = getSundaysOfYear(APP_YEAR);
  // Una sola instrucción para todas las filas: Turso corta las transacciones a los 5 s
  // y 260 inserciones remotas, una por una, no alcanzan a terminar.
  const total = db.prepare('SELECT COUNT(*) AS c FROM lessons WHERE year = ?').get(APP_YEAR).c;
  if (total < categories.length * sundays.length) {
    const rows = categories.flatMap((cat) =>
      sundays.map((s) => [cat.id, APP_YEAR, s.month, s.date, s.weekIndex, now])
    );
    db.prepare(
      `INSERT OR IGNORE INTO lessons (category_id, year, month, sunday_date, week_index, updated_at)
       VALUES ${rows.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`
    ).run(...rows.flat());
  }

  // Seed default Leader accounts (idempotent)
  const leaderUser = (process.env.LEADER_USERNAME || 'yeseaycardi').trim().toLowerCase();
  const leaderPass = process.env.LEADER_PASSWORD || 'yeseaycardi';
  const leaderName = process.env.LEADER_NAME || 'Yese Aycardi (Líder)';

  const leadersToEnsure = [
    { username: leaderUser, password: leaderPass, full_name: leaderName, role: 'lider' },
    { username: 'deisalas', password: process.env.DEISALAS_PASSWORD || 'deisalas', full_name: 'Deibis Salas (Líder)', role: 'lider' },
    { username: 'anaojeda', password: process.env.ANAOJEDA_PASSWORD || 'anaojeda', full_name: 'Ana Ojeda (Líder ED)', role: 'lider_ed' },
  ];

  // Migrate legacy default username 'lider' -> yeseaycardi if present
  const oldDefaultLeader = db.prepare("SELECT id FROM users WHERE role = 'lider' AND LOWER(username) = 'lider'").get();
  if (oldDefaultLeader) {
    db.prepare('UPDATE users SET username = ?, password_hash = ?, full_name = ?, church_id = ? WHERE id = ?')
      .run(leaderUser, hashPassword(leaderPass), leaderName, defaultChurchId, oldDefaultLeader.id);
    console.log(`[Lecciones 2027] Cuenta de líder actualizada a usuario "${leaderUser}"`);
  }

  for (const acct of leadersToEnsure) {
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(acct.username.toLowerCase());
    if (!existing) {
      db.prepare(
        `INSERT INTO users (username, password_hash, full_name, role, active, church_id, created_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`
      ).run(acct.username.toLowerCase(), hashPassword(acct.password), acct.full_name, acct.role, defaultChurchId, now);
      console.log(`[Lecciones 2027] Cuenta creada: ${acct.username} (${acct.role})`);
    }
  }

  return { db, paths };
}



export async function createBackup(db, backupsDir, reason = 'auto') {
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'auto';
  const filename = `lecciones-vk-${stamp}-${safeReason}.sqlite`;
  const target = path.join(backupsDir, filename);

  await backup(db, target);

  // Retain last 30 backups
  const files = fs.readdirSync(backupsDir)
    .filter((f) => f.endsWith('.sqlite'))
    .sort()
    .reverse();
  for (const old of files.slice(30)) {
    try {
      fs.unlinkSync(path.join(backupsDir, old));
    } catch {
      // ignore cleanup error
    }
  }

  const stat = fs.statSync(target);
  return { filename, size_bytes: stat.size, created_at: stat.mtime.toISOString() };
}

export function listBackups(backupsDir) {
  if (!fs.existsSync(backupsDir)) return [];
  return fs.readdirSync(backupsDir)
    .filter((f) => f.endsWith('.sqlite') && /^lecciones-vk-[a-zA-Z0-9_-]+\.sqlite$/.test(f))
    .map((filename) => {
      const stat = fs.statSync(path.join(backupsDir, filename));
      return {
        filename,
        size_bytes: stat.size,
        created_at: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}
