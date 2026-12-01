import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SERVER_DIR = path.join(ROOT_DIR, 'server');
const DATA_DIR = path.join(SERVER_DIR, 'data');
const DB_FILE = path.join(DATA_DIR, 'green_hospital.db');
const SCHEMA_FILE = path.join(SERVER_DIR, 'prisma', 'schema.prisma');
const INIT_SQL_FILE = path.join(SERVER_DIR, 'prisma', 'sqlite-init.sql');
const ROOT_ENV_FILE = path.join(ROOT_DIR, '.env');
const ENV_EXAMPLE_FILE = path.join(ROOT_DIR, '.env.example');
const isQuick = process.argv.includes('--quick');

function checkNodeVersion() {
  const major = Number(process.versions.node.split('.')[0] || 0);
  if (major < 22) {
    console.warn(
      `[setup] Warning: Node.js ${process.versions.node} detected. Node.js 22 LTS (>=22.0.0) is recommended.`
    );
  }
}

function ensureDirectories() {
  for (const dir of [
    DATA_DIR,
    path.join(ROOT_DIR, 'media'),
    path.join(ROOT_DIR, 'media', 'profiles'),
    path.join(ROOT_DIR, 'media', 'refund_evidence'),
    path.join(ROOT_DIR, 'media', 'complaints'),
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function toPrismaSqliteUrl(filePath) {
  return `file:${path.resolve(filePath).replace(/\\/g, '/')}`;
}

function ensureEnvFile() {
  const defaultDbLine = 'DATABASE_URL=file:./server/data/green_hospital.db';
  if (!fs.existsSync(ROOT_ENV_FILE)) {
    let template = fs.existsSync(ENV_EXAMPLE_FILE)
      ? fs.readFileSync(ENV_EXAMPLE_FILE, 'utf-8')
      : [
          'JWT_SECRET=',
          'TIME_ZONE=Asia/Dhaka',
          defaultDbLine,
          'HOSPITAL_NAME=Green Hospital',
          'HOSPITAL_PHONE=+88096100016211',
          'HOSPITAL_ADDRESS=Dhaka, Bangladesh',
          'PUBLIC_BASE_URL=http://localhost:8000',
          'SEED_STARTER_ACCOUNTS=1',
          'SEED_STARTER_PASSWORD=abc123',
        ].join('\n') + '\n';

    const randomSecret = crypto.randomBytes(32).toString('hex');
    if (/^JWT_SECRET=CHANGE_THIS.*$/m.test(template) || /^JWT_SECRET=\s*$/m.test(template)) {
      template = template.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomSecret}`);
    } else if (!/^JWT_SECRET=/m.test(template)) {
      template = `JWT_SECRET=${randomSecret}\n${template}`;
    }
    if (/^SEED_STARTER_ACCOUNTS=0\s*$/m.test(template)) {
      template = template.replace(/^SEED_STARTER_ACCOUNTS=0\s*$/m, 'SEED_STARTER_ACCOUNTS=1');
    }
    if (/^SEED_STARTER_PASSWORD=\s*$/m.test(template)) {
      template = template.replace(/^SEED_STARTER_PASSWORD=\s*$/m, 'SEED_STARTER_PASSWORD=abc123');
    }
    if (!/^DATABASE_URL=/m.test(template)) {
      template += `\n${defaultDbLine}\n`;
    }
    fs.writeFileSync(ROOT_ENV_FILE, template, 'utf-8');
    console.log('[setup] Created .env with SQLite configuration and generated JWT_SECRET.');
    return;
  }

  const current = fs.readFileSync(ROOT_ENV_FILE, 'utf-8');
  let updated = current;
  let changed = false;

  if (!/^DATABASE_URL=/m.test(updated)) {
    updated = updated.replace(/\s*$/, '') + `\n\n# SQLite Database\n${defaultDbLine}\n`;
    changed = true;
  } else {
    const dbMatch = updated.match(/^DATABASE_URL=(.*)$/m);
    if (dbMatch && /^["']?postgres(ql)?:\/\//i.test(dbMatch[1].trim())) {
      updated = updated.replace(/^DATABASE_URL=.*$/m, defaultDbLine);
      changed = true;
    }
  }

  if (changed) {
    fs.writeFileSync(ROOT_ENV_FILE, updated, 'utf-8');
    console.log('[setup] Updated .env to point DATABASE_URL to local SQLite storage.');
  }
}

function getGeneratedClientTimestamp() {
  const candidates = [
    path.join(ROOT_DIR, 'node_modules', '.prisma', 'client', 'index.js'),
    path.join(SERVER_DIR, 'node_modules', '.prisma', 'client', 'index.js'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return fs.statSync(p).mtimeMs;
    }
  }
  return 0;
}

function runInServer(command, extraEnv = {}) {
  execSync(command, {
    cwd: SERVER_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: toPrismaSqliteUrl(DB_FILE),
      ...extraEnv,
    },
  });
}

function needsPrismaGenerate() {
  if (!fs.existsSync(SCHEMA_FILE)) return false;
  const generatedAt = getGeneratedClientTimestamp();
  if (!generatedAt) return true;
  return fs.statSync(SCHEMA_FILE).mtimeMs > generatedAt;
}

function main() {
  checkNodeVersion();
  ensureDirectories();
  ensureEnvFile();

  if (!fs.existsSync(path.join(SERVER_DIR, 'node_modules')) || !fs.existsSync(SCHEMA_FILE)) {
    return;
  }

  if (needsPrismaGenerate()) {
    console.log('[setup] Generating Prisma Client for SQLite...');
    runInServer('pnpm exec prisma generate');
  }

  if (!fs.existsSync(INIT_SQL_FILE)) {
    return;
  }

  const dbExisted = fs.existsSync(DB_FILE) && fs.statSync(DB_FILE).size > 0;
  if (!isQuick || !dbExisted) {
    if (fs.existsSync(path.join(SERVER_DIR, 'src', 'migrate.ts'))) {
      console.log('[setup] Ensuring SQLite database schema (non-destructive)...');
      runInServer('pnpm exec tsx src/migrate.ts');
    }
    if (!dbExisted && fs.existsSync(path.join(SERVER_DIR, 'src', 'seed', 'seed.ts'))) {
      console.log('[setup] Seeding initial Green Hospital directory & demo accounts...');
      runInServer('pnpm exec tsx src/seed/seed.ts');
    }
  }
}

try {
  main();
} catch (err) {
  console.error('[setup] Setup step failed:', err instanceof Error ? err.message : err);
  process.exit(1);
}
