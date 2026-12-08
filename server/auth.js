import { createHash, randomBytes } from 'node:crypto';
import { adminIdentity, adminSessionKey, matchesAdminPassword, normalizeAdminUsername } from './admin-credentials.js';
import { InputError, internalEmailSuffix } from './store.js';

const attemptWindow = 10 * 60_000;
const sessionLifetime = 14 * 86_400_000;
const sessionCookie = 'mcm_session';
const hash = (value) => createHash('sha256').update(value).digest('hex');

function countAttempt(attempts, key, maximum) {
  const now = Date.now();
  for (const [id, attempt] of attempts) if (attempt.until <= now) attempts.delete(id);
  const limit = attempts.get(key) ?? { until: now + attemptWindow, count: 0 };
  if (limit.count >= maximum) throw new InputError('尝试次数过多，请稍后再试。', 429);
  attempts.set(key, { ...limit, count: limit.count + 1 });
}

export function createAuth(store, config) {
  const credentials = config.adminCredentials;
  const privilegedKey = adminSessionKey(credentials);
  const adminAttempts = new Map();
  const studentAttempts = new Map();
  const cookieOptions = { path: '/', httpOnly: true, sameSite: 'lax', secure: config.secureCookies };

  function tokenFrom(req) {
    if (req.headers.authorization?.startsWith('Bearer ')) {
      return /^Bearer (mp_[a-f0-9]{64})$/.exec(req.headers.authorization)?.[1] ?? null;
    }
    const cookie = req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(`${sessionCookie}=`));
    const token = cookie?.slice(sessionCookie.length + 1) ?? '';
    return /^[a-f0-9]{64}$/.test(token) ? token : null;
  }

  function createSession(req, res, userId, adminKey = null, miniProgram = false) {
    const token = (miniProgram ? 'mp_' : '') + randomBytes(32).toString('hex');
    store.transaction(() => {
      const previous = tokenFrom(req);
      if (previous && previous.startsWith('mp_') === miniProgram) {
        store.run('DELETE FROM sessions WHERE tokenHash = ?', hash(previous));
      }
      store.run('DELETE FROM sessions WHERE expires <= ?', Date.now());
      store.run('INSERT INTO sessions (tokenHash, userId, expires, adminKey) VALUES (?, ?, ?, ?)',
        hash(token), userId, Date.now() + sessionLifetime, adminKey);
    });
    if (miniProgram) return token;
    res.cookie(sessionCookie, token, { ...cookieOptions, maxAge: sessionLifetime });
  }

  return {
    adminEnabled: !!credentials,
    viewer(req) {
      const token = tokenFrom(req);
      if (!token) return null;
      const viewer = store.get(`SELECT u.id, u.email, u.studentName, s.adminKey
        FROM users u JOIN sessions s ON s.userId = u.id WHERE s.tokenHash = ? AND s.expires > ?`, hash(token), Date.now());
      if (!viewer || (viewer.adminKey && (token.startsWith('mp_') || viewer.adminKey !== privilegedKey))) return null;
      return { id: viewer.id, email: viewer.email.endsWith(internalEmailSuffix) ? null : viewer.email,
        isAdmin: !!viewer.adminKey, username: viewer.adminKey ? credentials.username : viewer.studentName ?? undefined };
    },
    createSession,
    registerStudent(req, res, body, miniProgram = false) {
      return createSession(req, res, store.registerStudent(body), null, miniProgram);
    },
    signInStudent(req, res, body, miniProgram = false) {
      countAttempt(studentAttempts, req.ip, 40);
      const userId = store.findStudent(body);
      if (!userId) throw new InputError('姓名或学号不正确。', 401);
      const token = createSession(req, res, userId, null, miniProgram);
      studentAttempts.get(req.ip).count--;
      return token;
    },
    async signInAdmin(req, res, username, password) {
      if (!credentials) throw new InputError('管理员登录尚未配置。', 503);
      countAttempt(adminAttempts, req.ip, 6);
      const match = typeof password === 'string' && password.length <= 256 && await matchesAdminPassword(credentials, password);
      if (normalizeAdminUsername(username) !== credentials.username || !match) {
        throw new InputError('账号或密码不正确。', 401);
      }
      store.run('INSERT INTO users (email) VALUES (?) ON CONFLICT(email) DO NOTHING', adminIdentity);
      const { id } = store.get('SELECT id FROM users WHERE email = ?', adminIdentity);
      createSession(req, res, id, privilegedKey);
      adminAttempts.delete(req.ip);
    },
    signOut(req, res) {
      const token = tokenFrom(req);
      if (token) store.run('DELETE FROM sessions WHERE tokenHash = ?', hash(token));
      if (!req.headers.authorization?.startsWith('Bearer ')) res.clearCookie(sessionCookie, cookieOptions);
    },
  };
}
