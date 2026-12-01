import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SERVER_ROOT = path.resolve(__dirname, '../..');
export const WORKSPACE_ROOT = path.resolve(SERVER_ROOT, '..');

const rootEnvPath = path.join(WORKSPACE_ROOT, '.env');
const serverEnvPath = path.join(SERVER_ROOT, '.env');
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}
if (fs.existsSync(serverEnvPath)) {
  dotenv.config({ path: serverEnvPath });
}

function toPrismaSqliteUrl(filePath: string): string {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  return `file:${resolved.replace(/\\/g, '/')}`;
}

function buildDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL?.trim() || '';
  if (raw && !/^postgres(ql)?:\/\//i.test(raw)) {
    if (raw.startsWith('file:')) {
      const target = raw.slice('file:'.length);
      if (target === ':memory:' || target.startsWith(':memory:')) {
        return raw;
      }
      if (path.isAbsolute(target)) {
        const normalized = toPrismaSqliteUrl(target);
        process.env.DATABASE_URL = normalized;
        return normalized;
      }
      const base =
        target.startsWith('./server/') || target.startsWith('server/') || target.startsWith('.\\server\\')
          ? WORKSPACE_ROOT
          : SERVER_ROOT;
      const normalized = toPrismaSqliteUrl(path.resolve(base, target));
      process.env.DATABASE_URL = normalized;
      return normalized;
    }
    return raw;
  }

  const defaultDbPath = path.join(SERVER_ROOT, 'data', 'green_hospital.db');
  const url = toPrismaSqliteUrl(defaultDbPath);
  process.env.DATABASE_URL = url;
  return url;
}

const databaseUrl = buildDatabaseUrl();
const nodeEnv = process.env.NODE_ENV || 'development';
const configuredJwt = process.env.JWT_SECRET || process.env.DJANGO_SECRET_KEY;
if (
  nodeEnv === 'production' &&
  (!configuredJwt || configuredJwt.length < 32 || /change.in.production|change.this/i.test(configuredJwt))
) {
  throw new Error('Set a production JWT_SECRET of at least 32 characters.');
}

const defaultMediaRoot = path.join(WORKSPACE_ROOT, 'media');
const mediaRoot = path.resolve(
  process.env.MEDIA_ROOT
    ? path.isAbsolute(process.env.MEDIA_ROOT)
      ? process.env.MEDIA_ROOT
      : path.resolve(WORKSPACE_ROOT, process.env.MEDIA_ROOT)
    : defaultMediaRoot
);
fs.mkdirSync(mediaRoot, { recursive: true });

export const env = {
  nodeEnv,
  port: Number(process.env.PORT || 5000),
  databaseUrl,
  jwtSecret: configuredJwt || 'green-hospital-dev-jwt-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  timeZone: process.env.TIME_ZONE || 'Asia/Dhaka',
  hospitalName: process.env.HOSPITAL_NAME || 'Green Hospital',
  hospitalPhone: process.env.HOSPITAL_PHONE || '+88096100016211',
  hospitalAddress: process.env.HOSPITAL_ADDRESS || 'Mirpur, Dhaka, Bangladesh',
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || 'http://localhost:8000').replace(/\/+$/, ''),
  sslcommerzStoreId: process.env.SSLCOMMERZ_STORE_ID || '',
  sslcommerzStorePassword: process.env.SSLCOMMERZ_STORE_PASSWORD || '',
  sslcommerzLive: process.env.SSLCOMMERZ_LIVE === '1' || process.env.SSLCOMMERZ_LIVE === 'true',
  seedStarterAccounts: process.env.SEED_STARTER_ACCOUNTS === '1',
  mediaRoot,
  clientUrl: process.env.CLIENT_URL || '',
};
