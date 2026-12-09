import express from 'express';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collaborationOptions, defaultSchool, exchangeModes, goalLabels, registrationGenders, roles, siteName, trackLabels } from '../shared/options.js';
import { loadAdminCredentials } from './admin-credentials.js';
import { createAuth } from './auth.js';
import { createLearningLibrary } from './learning-library.js';
import { InputError, openStore } from './store.js';
import { registrationWorkbook } from './registration-export.js';
import { createOpportunities } from './opportunities.js';

const localPath = (path) => fileURLToPath(new URL(path, import.meta.url));
const pdfHeader = Buffer.from('%PDF-');

function resumeFilename(header = '') {
  try {
    const name = decodeURIComponent(header).split(/[\\/]/).at(-1)
      .replace(/[\u0000-\u001F\u007F]/g, '').trim();
    if (/\.pdf$/i.test(name) && [...name].length <= 150) return name;
  } catch {
    // Use a safe default for a malformed filename header.
  }
  return 'resume.pdf';
}

export function createApp({
  database, secureCookies = false, publicOrigin, adminCredentials = null, advisorPath,
  contestYear = 2027, libraryPath,
} = {}) {
  const dbPath = database ?? localPath('../data/club.sqlite');
  const store = openStore(dbPath, advisorPath);
  const library = createLearningLibrary(libraryPath ??
    (dbPath === ':memory:' ? localPath('../data/learning-library') : resolve(dirname(dbPath), 'learning-library')));
  const auth = createAuth(store, { secureCookies, adminCredentials });
  const opportunities = createOpportunities();
  const year = Number(contestYear);
  if (!Number.isInteger(year) || year < 2000 || year > 2099) throw new Error('CONTEST_YEAR 必须是四位参赛年份。');
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
    });
    next();
  });

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (['GET', 'HEAD'].includes(req.method)) return next();
    const origin = req.get('origin');
    const expected = publicOrigin ?? `${secureCookies ? 'https' : 'http'}://${req.get('host')}`;
    if (req.get('sec-fetch-site') === 'cross-site' || (origin && origin !== expected)) {
      throw new InputError('请从组队站页面执行此操作。', 403);
    }
    next();
  });
  api.use(express.json({ limit: '12kb' }));
  const body = (req) => req.body && typeof req.body === 'object' ? req.body : {};
  const id = (value) => {
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < 1) throw new InputError('目标不存在。', 404);
    return number;
  };

  api.get('/state', (req, res) => {
    const viewer = auth.viewer(req);
    const state = store.getState(viewer, !!viewer);
    if (state.viewer) {
      state.viewer.isAdmin = viewer.isAdmin;
      state.viewer.username = viewer.username;
    }
    res.json({ ...state, unreadMessages: viewer ? store.unreadMessages(viewer.id) : 0, adminLogin: auth.adminEnabled });
  });
  api.get('/app-options', (_req, res) => res.json({
    school: defaultSchool, roles, tracks: trackLabels, goals: goalLabels,
    collaboration: collaborationOptions, genders: registrationGenders, exchangeModes,
  }));
  api.get('/opportunities', (req, res) => res.json(opportunities.list(req.query)));
  api.get('/opportunities/draw', (req, res) => res.json(opportunities.draw(req.query)));
  api.get('/opportunities/:id', (req, res) => res.json(opportunities.detail(req.params.id)));
  function requireAdmin(req) {
    const viewer = auth.viewer(req);
    if (!viewer) throw new InputError('请先登录。', 401);
    if (!viewer.isAdmin) throw new InputError('仅管理员可以查看报名管理数据。', 403);
    return viewer;
  }
  api.get('/admin/students', (req, res) => {
    requireAdmin(req);
    res.json({ students: store.listStudentIds() });
  });
  api.get('/admin/teams', (req, res) => {
    requireAdmin(req);
    const { stats, teams, unassigned } = store.registrationOverview();
    const person = ({ userId, name, nickname, role, major, grade }) => ({ userId, name, nickname, role, major, grade });
    res.json({ contestYear: year, stats, teams: teams.map(({ members, advisor, ...team }) => ({
      ...team, members: members.map(person), advisorName: advisor?.name ?? '',
    })), unassigned: unassigned.map(person) });
  });
  api.put('/admin/teams/:id/registration', (req, res) => {
    requireAdmin(req);
    store.saveTeamRegistration(id(req.params.id), body(req));
    res.json({ ok: true });
  });
  api.get('/admin/teams/export.xlsx', (req, res) => {
    requireAdmin(req);
    const roster = store.registrationOverview();
    res.attachment(`${year}美赛参赛报名统计表.xlsx`).send(registrationWorkbook(roster, year));
  });
  api.get('/admin/unassigned/export.xlsx', (req, res) => {
    requireAdmin(req);
    const { unassigned } = store.registrationOverview();
    res.attachment(`${year}美赛未入队同学.xlsx`).send(registrationWorkbook({ unassigned }, year));
  });
  api.post('/auth/register', (req, res) => {
    auth.registerStudent(req, res, body(req));
    res.status(201).json({ ok: true });
  });
  api.post('/auth/login', (req, res) => {
    auth.signInStudent(req, res, body(req));
    res.json({ ok: true });
  });
  api.post('/auth/miniprogram/register', (req, res) => {
    res.status(201).json({ token: auth.registerStudent(req, res, body(req), true) });
  });
  api.post('/auth/miniprogram/login', (req, res) => {
    res.json({ token: auth.signInStudent(req, res, body(req), true) });
  });
  api.post('/auth/admin', async (req, res) => {
    const { username, password } = body(req);
    await auth.signInAdmin(req, res, username, password);
    res.json({ ok: true });
  });
  api.post('/auth/logout', (req, res) => {
    auth.signOut(req, res);
    res.json({ ok: true });
  });

  function requireViewer(req) {
    const viewer = auth.viewer(req);
    if (!viewer) throw new InputError('请先登录。', 401);
    return viewer;
  }
  function signedIn(handler) {
    return (req, res) => {
      const viewer = requireViewer(req);
      res.json({ ok: true, ...handler(viewer.id, req) });
    };
  }

  api.get('/advisors', signedIn(() => ({ advisors: store.listAdvisors() })));
  api.get('/library', signedIn(() => library.catalog()));
  api.get('/library/files/:id', (req, res, next) => {
    requireViewer(req);
    library.send(req, res, next);
  });
  api.get('/library/collections/:id', (req, res, next) => {
    requireViewer(req);
    library.send(req, res, next, true);
  });
  api.get('/messages', signedIn((userId) => store.listConversations(userId)));
  api.get('/messages/unread', signedIn((userId) => ({ unreadMessages: store.unreadMessages(userId) })));
  api.get('/messages/:peerId', signedIn((userId, req) => {
    const before = req.query.before == null ? undefined : id(req.query.before);
    const after = req.query.after == null ? undefined : id(req.query.after);
    if (before && after) throw new InputError('请选择一个私信分页方向。');
    return store.readConversation(userId, id(req.params.peerId), { before, after });
  }));
  api.post('/messages/:peerId', signedIn((userId, req) => store.sendMessage(userId, id(req.params.peerId), body(req))));
  api.post('/messages/:peerId/read', signedIn((userId, req) =>
    store.markConversationRead(userId, id(req.params.peerId), id(body(req).through))));
  api.put('/profile', signedIn((userId, req) => store.saveProfile(userId, body(req))));
  api.put('/profile/resume', (req, res, next) => {
    res.locals.resumeOwner = requireViewer(req).id;
    next();
  }, express.raw({ type: 'application/pdf', limit: '10mb' }), (req, res) => {
    const pdf = req.body;
    if (!Buffer.isBuffer(pdf) || !pdf.subarray(0, pdfHeader.length).equals(pdfHeader) ||
      !pdf.subarray(-1024).includes('%%EOF')) {
      throw new InputError('请选择有效的 PDF 文件。');
    }
    const filename = resumeFilename(req.get('x-resume-name'));
    store.saveResume(res.locals.resumeOwner, filename, pdf);
    res.json({ ok: true, resume: { filename } });
  });
  api.delete('/profile/resume', signedIn((userId) => store.removeResume(userId)));
  api.get('/resumes/:id', (req, res) => {
    requireViewer(req);
    const resume = store.getResume(id(req.params.id));
    if (!resume) throw new InputError('该同学尚未上传简历。', 404);
    const filename = encodeURIComponent(resume.filename)
      .replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    res.type('application/pdf').set('Content-Disposition', `inline; filename="resume.pdf"; filename*=UTF-8''${filename}`)
      .send(Buffer.from(resume.pdf));
  });
  api.post('/teams', signedIn((userId, req) => ({ teamId: store.createTeam(userId, body(req)) })));
  api.post('/teams/join', signedIn((userId, req) => store.joinByCode(userId, body(req))));
  api.put('/teams/:id', signedIn((userId, req) => store.editTeam(userId, id(req.params.id), body(req))));
  api.put('/teams/:id/advisor', signedIn((userId, req) => store.selectAdvisor(userId, id(req.params.id), body(req).id)));
  api.put('/teams/:id/captain', signedIn((userId, req) =>
    store.transferCaptain(userId, id(req.params.id), id(body(req).memberId))));
  api.post('/teams/:id/code', signedIn((userId, req) => store.regenerateCode(userId, id(req.params.id))));
  api.post('/teams/:id/leave', signedIn((userId, req) => store.leaveTeam(userId, id(req.params.id))));
  api.delete('/teams/:id/members/:memberId', signedIn((userId, req) =>
    store.removeMember(userId, id(req.params.id), id(req.params.memberId))));
  api.put('/teams/:id/members/:memberId/role', signedIn((userId, req) =>
    store.changeMemberRole(userId, id(req.params.id), id(req.params.memberId), body(req))));
  api.post('/teams/:id/disband', signedIn((userId, req) => store.disbandTeam(userId, id(req.params.id))));
  api.post('/requests', signedIn((userId, req) => store.makeRequest(userId, body(req))));
  api.post('/requests/:id', signedIn((userId, req) => store.resolveRequest(userId, id(req.params.id), body(req).action)));
  api.post('/people/:id/connect', signedIn((userId, req) => store.connect(userId, id(req.params.id), body(req))));
  api.post('/connections/:id', signedIn((userId, req) => store.resolveConnection(userId, id(req.params.id), body(req).action)));
  api.use((_req, res) => res.status(404).json({ error: '接口不存在。' }));
  api.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof InputError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: '提交内容过长。' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: '提交格式无效。' });
    console.error(error);
    res.status(500).json({ error: '服务暂时不可用，请稍后重试。' });
  });
  app.use('/api', api);
  app.use(express.static(localPath('../dist'), {
    setHeaders(res, path) {
      if (path.endsWith('.html')) res.set('Cache-Control', 'no-cache');
    },
  }));
  return { app, store };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const host = process.env.HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? '4180');
  const publicOrigin = process.env.PUBLIC_ORIGIN
    ? new URL(process.env.PUBLIC_ORIGIN).origin : undefined;
  const { app } = createApp({
    publicOrigin,
    adminCredentials: loadAdminCredentials(process.env.ADMIN_CREDENTIALS_PATH || undefined),
    contestYear: process.env.CONTEST_YEAR,
    advisorPath: process.env.ADVISORS_PATH,
    database: process.env.DB_PATH,
    libraryPath: process.env.LEARNING_LIBRARY_DIR,
    secureCookies: publicOrigin?.startsWith('https:') ?? false,
  });
  app.listen(port, host, () => {
    console.log(`${siteName} http://${host}:${port}`);
  });
}
