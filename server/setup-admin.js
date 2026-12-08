import { randomBytes } from 'node:crypto';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminCredentialsFile, makeAdminCredentials, normalizeAdminUsername } from './admin-credentials.js';

const username = normalizeAdminUsername(process.argv[2] ?? 'mathsoul-admin');
const password = randomBytes(24).toString('base64url');
const credentials = await makeAdminCredentials(username, password);
const credentialsPath = process.env.ADMIN_CREDENTIALS_PATH || adminCredentialsFile;
const accessPath = fileURLToPath(new URL('../data/admin-sign-in.txt', import.meta.url));
const privateFile = { encoding: 'utf8', flag: 'wx', mode: 0o600 };

mkdirSync(dirname(credentialsPath), { recursive: true });
mkdirSync(dirname(accessPath), { recursive: true });
writeFileSync(accessPath, `MathSoul 管理员登录\n账号 ${username}\n密码 ${password}\n`, privateFile);
try {
  writeFileSync(credentialsPath, `${JSON.stringify(credentials, null, 2)}\n`, privateFile);
} catch (error) {
  unlinkSync(accessPath);
  throw error;
}
console.log(`管理员初始登录信息已保存到 ${accessPath}`);
