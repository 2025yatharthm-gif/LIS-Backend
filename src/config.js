import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(overrides = {}) {
  const rawDbPath = overrides.dbPath ?? process.env.DB_PATH ?? './data/library.db';
  const dbPath =
    rawDbPath === ':memory:'
      ? ':memory:'
      : path.isAbsolute(rawDbPath)
        ? rawDbPath
        : path.resolve(backendRoot, rawDbPath);

  return {
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    port: parsePositiveInt(overrides.port ?? process.env.PORT, 4000),
    dbPath,
    jwtSecret:
      overrides.jwtSecret ??
      process.env.JWT_SECRET ??
      'dev-only-fallback-secret-change-in-env',
    jwtExpiresIn: overrides.jwtExpiresIn ?? process.env.JWT_EXPIRES_IN ?? '12h',
    loanDays: parsePositiveInt(overrides.loanDays ?? process.env.LOAN_DAYS, 14),
    maxReissues: parsePositiveInt(overrides.maxReissues ?? process.env.MAX_REISSUES, 2),
    maxActiveBooks: parsePositiveInt(
      overrides.maxActiveBooks ?? process.env.MAX_ACTIVE_BOOKS,
      5
    ),
    corsOrigin: overrides.corsOrigin ?? process.env.CORS_ORIGIN ?? '*'
  };
}
