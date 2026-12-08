import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt);
const keyLength = 64;
export const adminCredentialsFile = fileURLToPath(new URL('../data/admin-credentials.json', import.meta.url));
export const adminIdentity = 'admin@mathsoul.invalid';

export function normalizeAdminUsername(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export async function makeAdminCredentials(username, password) {
  if (!/^[a-z0-9][a-z0-9_-]{2,47}$/.test(username)) throw new Error('管理员账号须为 3 至 48 位字母、数字、连字符或下划线。');
  const salt = randomBytes(16).toString('hex');
  const hash = (await deriveKey(password, salt, keyLength)).toString('hex');
  return { username, salt, hash };
}

export function loadAdminCredentials(path = adminCredentialsFile) {
  try {
    const { username, salt, hash } = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof username !== 'string' || !/^[a-z0-9][a-z0-9_-]{2,47}$/.test(username) ||
      typeof salt !== 'string' || !/^[a-f0-9]{32}$/.test(salt) || typeof hash !== 'string' || !/^[a-f0-9]{128}$/.test(hash)) {
      throw new Error('管理员凭据文件格式无效。');
    }
    return { username, salt, hash };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function adminSessionKey(credentials) {
  if (!credentials) return null;
  return createHash('sha256').update(`${credentials.username}:${credentials.salt}:${credentials.hash}`).digest('hex');
}

export async function matchesAdminPassword(credentials, password) {
  const candidate = await deriveKey(password, credentials.salt, keyLength);
  return timingSafeEqual(candidate, Buffer.from(credentials.hash, 'hex'));
}
