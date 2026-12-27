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
    color: '#2E5FA8',
    sort_order: 1,
  },
  {
    slug: 'corderitos',
    name: 'Corderitos',
    description: 'Primeros pasos en la fe',
    color: '#C45B7A',
    sort_order: 2,
  },
  {
    slug: 'luceritos',
    name: 'Luceritos',
    description: 'Aprendiendo a brillar con Jesús',
    color: '#C9821E',
    sort_order: 3,
  },
  {
    slug: 'rayos-de-luz',
    name: 'Rayos de Luz',
    description: 'Creciendo en la Palabra',
    color: '#25855A',
    sort_order: 4,
  },
  {
    slug: 'embajadores',
    name: 'Embajadores',
    description: 'Líderes y mensajeros de Cristo',
    color: '#6B4E9B',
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

export function initDatabase(dataDir) {
  const paths = getPaths(dataDir);
  const db = new DatabaseSync(paths.dbPath);

  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('lider', 'maestro')),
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

  // Seed categories (idempotent)
  const insertCat = db.prepare(
    `INSERT OR IGNORE INTO categories (slug, name, description, color, sort_order)
     VALUES (?, ?, ?, ?, ?)`
  );
  for (const cat of CATEGORIES_SEED) {
    insertCat.run(cat.slug, cat.name, cat.description, cat.color, cat.sort_order);
  }

  // Seed all 52 Sundays of 2027 x 5 categories = 260 lessons (idempotent)
  const categories = db.prepare('SELECT id, slug FROM categories ORDER BY sort_order').all();
  const sundays = getSundaysOfYear(APP_YEAR);
  const insertLesson = db.prepare(
    `INSERT OR IGNORE INTO lessons (category_id, year, month, sunday_date, week_index, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  db.exec('BEGIN');
  try {
    for (const cat of categories) {
      for (const s of sundays) {
        insertLesson.run(cat.id, APP_YEAR, s.month, s.date, s.weekIndex, now);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  // Seed or migrate default Leader account to requested credentials
  const leaderUser = (process.env.LEADER_USERNAME || 'yeseaycardi').trim().toLowerCase();
  const leaderPass = process.env.LEADER_PASSWORD || 'yeseaycardi';
  const leaderName = process.env.LEADER_NAME || 'Yese Aycardi (Líder)';

  const leaderCount = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'lider'").get().c;
  let leaderId = null;
  if (leaderCount === 0) {
    const info = db.prepare(
      `INSERT INTO users (username, password_hash, full_name, role, active, created_at)
       VALUES (?, ?, ?, 'lider', 1, ?)`
    ).run(leaderUser, hashPassword(leaderPass), leaderName, now);
    leaderId = Number(info.lastInsertRowid);
    console.log(`[Lecciones Vk] Cuenta de líder creada: usuario "${leaderUser}"`);
  } else {
    const oldDefaultLeader = db.prepare("SELECT id FROM users WHERE role = 'lider' AND LOWER(username) = 'lider'").get();
    if (oldDefaultLeader) {
      db.prepare('UPDATE users SET username = ?, password_hash = ?, full_name = ? WHERE id = ?')
        .run(leaderUser, hashPassword(leaderPass), leaderName, oldDefaultLeader.id);
      console.log(`[Lecciones Vk] Cuenta de líder actualizada a usuario "${leaderUser}"`);
    }
    leaderId = db.prepare("SELECT id FROM users WHERE role = 'lider' ORDER BY id LIMIT 1").get().id;
  }

  // Optional demo teachers and sample lessons so every state/screen is visible on first run
  const shouldSeedDemo = process.env.SEED_DEMO !== 'false';
  const teacherCount = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'maestro'").get().c;
  if (shouldSeedDemo && teacherCount === 0) {
    seedDemoData(db, leaderId, now);
  }

  return { db, paths };
}

function seedDemoData(db, leaderId, now) {
  const anaInfo = db.prepare(
    `INSERT INTO users (username, password_hash, full_name, role, active, created_at)
     VALUES (?, ?, ?, 'maestro', 1, ?)`
  ).run('ana', hashPassword('Maestro2027!'), 'Ana Martínez', now);
  const anaId = Number(anaInfo.lastInsertRowid);

  const carlosInfo = db.prepare(
    `INSERT INTO users (username, password_hash, full_name, role, active, created_at)
     VALUES (?, ?, ?, 'maestro', 1, ?)`
  ).run('carlos', hashPassword('Maestro2027!'), 'Carlos Gómez', now);
  const carlosId = Number(carlosInfo.lastInsertRowid);

  const catBySlug = Object.fromEntries(
    db.prepare('SELECT id, slug FROM categories').all().map((c) => [c.slug, c.id])
  );

  // Assign Corderitos (Jan & Feb) and Luceritos (Jan) to Ana
  db.prepare(
    `UPDATE lessons SET maestro_id = ? WHERE category_id = ? AND month IN (1, 2)`
  ).run(anaId, catBySlug['corderitos']);
  db.prepare(
    `UPDATE lessons SET maestro_id = ? WHERE category_id = ? AND month = 1`
  ).run(anaId, catBySlug['luceritos']);

  // Assign Escogidos de Cristo (Jan & Feb) and Rayos de Luz (Jan) to Carlos
  db.prepare(
    `UPDATE lessons SET maestro_id = ? WHERE category_id = ? AND month IN (1, 2)`
  ).run(carlosId, catBySlug['escogidos-de-cristo']);
  db.prepare(
    `UPDATE lessons SET maestro_id = ? WHERE category_id = ? AND month = 1`
  ).run(carlosId, catBySlug['rayos-de-luz']);

  // Helper to populate a sample lesson with history
  const updateSample = (slug, sundayDate, data, history) => {
    const lesson = db.prepare(
      'SELECT id FROM lessons WHERE category_id = ? AND sunday_date = ?'
    ).get(catBySlug[slug], sundayDate);
    if (!lesson) return;

    db.prepare(
      `UPDATE lessons SET
        tema = ?, objetivo = ?, versiculo_memoria = ?, bases_biblicas = ?,
        motivacion = ?, desarrollo = ?, conclusion = ?, evaluacion = ?,
        trabajo_manual = ?, ayudas_didacticas = ?, observaciones_lider = ?,
        estado = ?, updated_at = ?, updated_by_id = ?
       WHERE id = ?`
    ).run(
      data.tema, data.objetivo, data.versiculo_memoria, data.bases_biblicas,
      data.motivacion, data.desarrollo, data.conclusion, data.evaluacion,
      data.trabajo_manual, data.ayudas_didacticas, data.observaciones_lider || '',
      data.estado, data.updated_at, data.updated_by_id, lesson.id
    );

    const insHist = db.prepare(
      `INSERT INTO status_history (lesson_id, from_status, to_status, user_id, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const h of history) {
      insHist.run(lesson.id, h.from, h.to, h.userId, h.note || '', h.at);
    }
  };

  // Sample 1: APROBADA
  updateSample(
    'corderitos',
    '2027-01-03',
    {
      tema: 'Dios creó un mundo maravilloso',
      objetivo: 'Que los niños reconozcan que Dios es el Creador de todas las cosas y le den gracias por su obra.',
      versiculo_memoria: 'En el principio creó Dios los cielos y la tierra. — Génesis 1:1',
      bases_biblicas: 'Génesis 1:1-31',
      motivacion: 'Mostrar una bolsa sorpresa con objetos de la naturaleza (hoja, flor, piedra) y preguntar: ¿Quién hizo todo esto?',
      desarrollo: '1. Dios habló y apareció la luz.\n2. Separó las aguas y creó el cielo.\n3. Hizo la tierra seca, las plantas y los árboles.\n4. Creó el sol, la luna y las estrellas.\n5. Llenó el mar de peces y el cielo de aves.\n6. Creó los animales y finalmente al ser humano a su imagen.',
      conclusion: 'Todo lo que vemos a nuestro alrededor es un regalo de Dios. Al terminar la semana, Dios vio que todo era bueno en gran manera.',
      evaluacion: 'Juego de preguntas con palmadas: mencionar un objeto y que los niños digan si lo hizo Dios o el hombre.',
      trabajo_manual: 'Móvil de la creación en cartulina con los 6 días y un cordón para colgar.',
      ayudas_didacticas: 'Láminas grandes de los días de la creación, crayones, tijeras punta roma y pegamento.',
      observaciones_lider: '¡Excelente lección! Muy clara y adaptada para los más pequeños. Aprobada.',
      estado: 'aprobada',
      updated_at: '2026-12-26T18:00:00.000Z',
      updated_by_id: leaderId,
    },
    [
      { from: 'borrador', to: 'enviada', userId: anaId, note: 'Lista para revisión.', at: '2026-12-25T14:20:00.000Z' },
      { from: 'enviada', to: 'aprobada', userId: leaderId, note: '¡Excelente lección! Muy clara y adaptada para los más pequeños.', at: '2026-12-26T18:00:00.000Z' },
    ]
  );

  // Sample 2: ENVIADA (ready in "Por revisar")
  updateSample(
    'corderitos',
    '2027-01-10',
    {
      tema: 'El arca de Noé y la obediencia',
      objetivo: 'Comprender que obedecer a Dios siempre nos cuida y bendice, tal como Noé obedeció.',
      versiculo_memoria: 'Y lo hizo así Noé; hizo conforme a todo lo que Dios le mandó. — Génesis 6:22',
      bases_biblicas: 'Génesis 6:9-22; 7:1-24',
      motivacion: 'Cantar "El arca de Noé" imitando los sonidos de los animales.',
      desarrollo: 'Explicar por qué Dios le pidió a Noé construir un arca gigante aunque no llovía.\nResaltar la paciencia de Noé al obedecer durante muchos años y la promesa del arcoíris.',
      conclusion: 'Dios siempre cumple sus promesas y cuida a los que le obedecen con amor.',
      evaluacion: 'Preguntar: ¿Qué hizo Noé cuando Dios le dio instrucciones? ¿Cómo podemos obedecer esta semana?',
      trabajo_manual: 'Arca de papel plegado con stickers de animales y arcoíris con papel crepé.',
      ayudas_didacticas: 'Títeres de animales, cartulina azul y papel de colores para el arcoíris.',
      estado: 'enviada',
      updated_at: '2026-12-26T20:15:00.000Z',
      updated_by_id: anaId,
    },
    [
      { from: 'borrador', to: 'enviada', userId: anaId, note: 'Subida para revisión del domingo 10.', at: '2026-12-26T20:15:00.000Z' },
    ]
  );

  // Sample 3: CON OBSERVACIONES
  updateSample(
    'escogidos-de-cristo',
    '2027-01-03',
    {
      tema: 'Identidad en Cristo para el nuevo año',
      objetivo: 'Ayudar a los jóvenes a comenzar el 2027 afirmados en quiénes son en Cristo.',
      versiculo_memoria: 'De modo que si alguno está en Cristo, nueva criatura es. — 2 Corintios 5:17',
      bases_biblicas: '2 Corintios 5:17; Efesios 2:10',
      motivacion: 'Dinámica de etiquetas: escribir cualidades verdaderas y falsas y analizar cuáles vienen de Dios.',
      desarrollo: 'Hablar sobre la diferencia entre lo que el mundo dice de nosotros y lo que Dios declara en su Palabra.',
      conclusion: 'Nuestro valor no depende de las redes sociales sino de la obra de Cristo.',
      evaluacion: 'Ronda breve de testimonios sobre un propósito espiritual para 2027.',
      trabajo_manual: 'Tarjeta personal de compromiso para guardar en la Biblia.',
      ayudas_didacticas: 'Post-its, marcadores y tarjetas de cartulina.',
      observaciones_lider: 'Muy buen enfoque, Carlos. Por favor amplía el desarrollo con al menos dos ejemplos bíblicos (por ejemplo, Gedeón o Pedro) y añade la lista de materiales exactos en Ayudas didácticas.',
      estado: 'con_observaciones',
      updated_at: '2026-12-26T16:40:00.000Z',
      updated_by_id: leaderId,
    },
    [
      { from: 'borrador', to: 'enviada', userId: carlosId, note: 'Envío primera versión.', at: '2026-12-24T19:00:00.000Z' },
      { from: 'enviada', to: 'con_observaciones', userId: leaderId, note: 'Ampliar desarrollo con dos ejemplos bíblicos y detallar materiales.', at: '2026-12-26T16:40:00.000Z' },
    ]
  );

  // Sample 4: ENVIADA (Carlos, ready in "Por revisar")
  updateSample(
    'rayos-de-luz',
    '2027-01-10',
    {
      tema: 'Jesús calma la tormenta',
      objetivo: 'Aprender a confiar en Jesús cuando sentimos miedo o enfrentamos problemas difíciles.',
      versiculo_memoria: 'En el día que temo, yo en ti confío. — Salmos 56:3',
      bases_biblicas: 'Marcos 4:35-41',
      motivacion: 'Dramatizar el viento y las olas con telas azules mientras todos participan.',
      desarrollo: 'Contar cómo los discípulos se asustaron en la barca mientras Jesús dormía, y cómo con una sola palabra trajo paz.',
      conclusion: 'No importa cuán grande sea la tormenta, si Jesús está en nuestra barca estamos seguros.',
      evaluacion: 'Preguntas en pareja: ¿Qué podemos hacer la próxima vez que tengamos miedo?',
      trabajo_manual: 'Barquito de papel en mar de cartulina con el versículo escrito en la vela.',
      ayudas_didacticas: 'Tela azul grande, barca de juguete y tarjeta con el Salmo 56:3.',
      estado: 'enviada',
      updated_at: '2026-12-26T21:10:00.000Z',
      updated_by_id: carlosId,
    },
    [
      { from: 'borrador', to: 'enviada', userId: carlosId, note: 'Enviada para revisión.', at: '2026-12-26T21:10:00.000Z' },
    ]
  );

  // Sample 5: BORRADOR
  updateSample(
    'corderitos',
    '2027-01-17',
    {
      tema: 'Dios cuida al pequeño Samuel',
      objetivo: 'Enseñar que Dios escucha y llama incluso a los más pequeños.',
      versiculo_memoria: 'Habla, porque tu siervo oye. — 1 Samuel 3:10',
      bases_biblicas: '1 Samuel 3:1-10',
      motivacion: '',
      desarrollo: '',
      conclusion: '',
      evaluacion: '',
      trabajo_manual: '',
      ayudas_didacticas: '',
      estado: 'borrador',
      updated_at: '2026-12-26T15:00:00.000Z',
      updated_by_id: anaId,
    },
    []
  );

  console.log('[Lecciones Vk] Datos de ejemplo iniciales creados (maestros: ana, carlos).');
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
