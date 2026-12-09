import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { availableExchangeModes, collaborationOptions, defaultSchool, exchangeModes, goals, missingRegistrationField,
  registrationGenders, roles, tracks } from '../shared/options.js';
import { loadAdvisors } from './advisors.js';

export const internalEmailSuffix = '@mathsoul.invalid';
const studentNameSQL = "COALESCE(u.studentName, NULLIF(d.name, ''), p.name)";

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function field(value, name, max, required = true) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (required && !text) throw new InputError(`请填写${name}。`);
  if (text.length > max) throw new InputError(`${name}最多 ${max} 字。`);
  return text;
}

function option(value, values, name) {
  if (!values.includes(value)) throw new InputError(`请选择有效的${name}。`);
  return value;
}

function studentCredentials({ name, studentId }) {
  return { name: field(name, '姓名', 64).normalize('NFC'), studentId: field(studentId, '学号', 32) };
}

// Leave legacy preferences open for the user to choose a collaboration mode or award target.
function publicPreferences({ availability, goal, ...record }) {
  return {
    ...record,
    goal: goals.includes(goal) ? goal : null,
    collaboration: collaborationOptions.includes(availability) ? availability : null,
  };
}

function profileValues(body) {
  return [
    field(body.name, '真实姓名', 64), defaultSchool,
    option(body.role, roles, '分工'), option(body.track, tracks, '赛题方向'),
    option(body.goal, goals, '参赛目标'), option(body.collaboration, collaborationOptions, '协作方式'),
    field(body.skills, '技能', 100, false), field(body.bio, '个人介绍', 300, false),
    Number(body.visible === true), field(body.grade, '年级', 20), field(body.major, '专业', 64),
  ];
}

function teamValues(body) {
  return [
    field(body.name, '队名', 32), field(body.school, '学校或范围', 48),
    option(body.track, tracks, '赛题方向'), option(body.goal, goals, '参赛目标'),
    option(body.collaboration, collaborationOptions, '协作方式'),
    field(body.description, '招募介绍', 360),
  ];
}

function registrationValues(value, realName) {
  const gender = option(value.gender, registrationGenders, '性别');
  const enrollmentYear = field(value.enrollmentYear, '入学年份', 4);
  const phone = field(value.phone, '电话号码', 32);
  if (!/^(19|20)\d{2}$/.test(enrollmentYear)) {
    throw new InputError('入学年份请填写四位年份。');
  }
  if (!/^\+?[\d ()-]+$/.test(phone) || (phone.match(/\d/g)?.length ?? 0) < 5) {
    throw new InputError('请输入有效的电话号码。');
  }
  return [realName, gender, enrollmentYear, phone, field(value.wechat, '微信号', 64, false)];
}

function advisorSelection(value, advisorsById) {
  if (value == null) return value;
  if (value.kind === 'directory' && advisorsById.has(value.id)) {
    return { kind: 'directory', id: value.id };
  }
  if (value.kind === 'custom') {
    return {
      kind: 'custom',
      name: field(value.name, '指导老师姓名', 64),
      title: field(value.title, '指导老师职称', 64, false),
      department: field(value.department, '指导老师院系或单位', 80, false),
      focus: field(value.focus, '指导老师研究方向或简介', 400, false),
      contact: field(value.contact, '指导老师联系方式', 200, false),
    };
  }
  throw new InputError('请选择有效的指导老师。');
}

const schema = `
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, studentName TEXT
  );
  CREATE TABLE IF NOT EXISTS profiles (
    userId INTEGER PRIMARY KEY REFERENCES users(id),
    name TEXT NOT NULL, school TEXT NOT NULL, role TEXT NOT NULL,
    track TEXT NOT NULL, goal TEXT NOT NULL, availability TEXT NOT NULL,
    skills TEXT NOT NULL, bio TEXT NOT NULL, visible INTEGER NOT NULL,
    grade TEXT NOT NULL DEFAULT '', major TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS student_identifiers (
    userId INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    studentId TEXT NOT NULL CHECK(length(trim(studentId)) BETWEEN 1 AND 32)
  );
  CREATE TABLE IF NOT EXISTS registrant_details (
    userId INTEGER PRIMARY KEY REFERENCES profiles(userId) ON DELETE CASCADE,
    name TEXT NOT NULL, gender TEXT NOT NULL, enrollmentYear TEXT NOT NULL, phone TEXT NOT NULL,
    wechat TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS resumes (
    userId INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    filename TEXT NOT NULL, pdf BLOB NOT NULL
  );
  CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT, captainId INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL, school TEXT NOT NULL, track TEXT NOT NULL, goal TEXT NOT NULL,
    availability TEXT NOT NULL, description TEXT NOT NULL, code TEXT UNIQUE,
    recruiting INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS team_advisors (
    teamId INTEGER PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
    selection TEXT NOT NULL CHECK(json_valid(selection))
  );
  CREATE TABLE IF NOT EXISTS team_registration (
    teamId INTEGER PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
    contestGroup TEXT NOT NULL, remarks TEXT NOT NULL, clubRemarks TEXT NOT NULL,
    campusNumber TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS memberships (
    userId INTEGER PRIMARY KEY REFERENCES users(id),
    teamId INTEGER NOT NULL REFERENCES teams(id), role TEXT NOT NULL,
    UNIQUE(teamId, role)
  );
  CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY, teamId INTEGER NOT NULL REFERENCES teams(id),
    userId INTEGER NOT NULL REFERENCES users(id), role TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('application', 'invitation')),
    message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending', 'accepted', 'declined', 'withdrawn', 'closed')),
    createdAt INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS requests_pending
    ON requests(teamId, userId) WHERE status = 'pending';
  CREATE INDEX IF NOT EXISTS requests_user ON requests(userId, createdAt);
  CREATE TABLE IF NOT EXISTS connections (
    id INTEGER PRIMARY KEY, senderId INTEGER NOT NULL REFERENCES users(id),
    recipientId INTEGER NOT NULL REFERENCES users(id), message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending', 'accepted', 'declined', 'withdrawn')),
    exchangeMode TEXT CHECK(exchangeMode IN ('phone', 'wechat', 'both')),
    createdAt INTEGER NOT NULL, CHECK(senderId != recipientId)
  );
  CREATE TABLE IF NOT EXISTS connection_contacts (
    connectionId INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
    userId INTEGER NOT NULL REFERENCES users(id), phone TEXT NOT NULL, wechat TEXT NOT NULL,
    PRIMARY KEY (connectionId, userId)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS connections_pending
    ON connections(min(senderId, recipientId), max(senderId, recipientId))
    WHERE status = 'pending';
  CREATE TABLE IF NOT EXISTS private_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    senderId INTEGER NOT NULL REFERENCES users(id),
    recipientId INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 1000),
    clientId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    readAt INTEGER,
    UNIQUE(senderId, clientId),
    CHECK(senderId != recipientId)
  );
  CREATE INDEX IF NOT EXISTS private_messages_sent ON private_messages(senderId, recipientId, id);
  CREATE INDEX IF NOT EXISTS private_messages_received ON private_messages(recipientId, senderId, id);
  CREATE INDEX IF NOT EXISTS private_messages_unread ON private_messages(recipientId) WHERE readAt IS NULL;
  CREATE INDEX IF NOT EXISTS private_messages_send_rate ON private_messages(senderId, createdAt);
  CREATE TABLE IF NOT EXISTS sessions (
    tokenHash TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL,
    adminKey TEXT
  );
`;

export function openStore(path, advisorPath) {
  const { byId: advisorsById, choices: advisorChoices } = loadAdvisors({ path: advisorPath });
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(schema);
  const get = (sql, ...params) => db.prepare(sql).get(...params);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const run = (sql, ...params) => db.prepare(sql).run(...params);

  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  transaction(() => {
    if (!all('PRAGMA table_info(users)').some(({ name }) => name === 'studentName')) {
      db.exec('ALTER TABLE users ADD COLUMN studentName TEXT');
    }
    if (get('PRAGMA foreign_key_list(student_identifiers)')?.table === 'profiles') {
      db.exec(`CREATE TABLE student_identifiers_next (
        userId INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        studentId TEXT NOT NULL CHECK(length(trim(studentId)) BETWEEN 1 AND 32)
      );
      INSERT INTO student_identifiers_next SELECT userId, studentId FROM student_identifiers;
      DROP TABLE student_identifiers;
      ALTER TABLE student_identifiers_next RENAME TO student_identifiers;`);
    }
    db.exec('CREATE INDEX IF NOT EXISTS student_identifiers_by_value ON student_identifiers(studentId)');
    const profileColumns = new Set(all('PRAGMA table_info(profiles)').map(({ name }) => name));
    if (!profileColumns.has('grade')) db.exec("ALTER TABLE profiles ADD COLUMN grade TEXT NOT NULL DEFAULT ''");
    if (!profileColumns.has('major')) db.exec("ALTER TABLE profiles ADD COLUMN major TEXT NOT NULL DEFAULT ''");
    if (!all('PRAGMA table_info(registrant_details)').some(({ name }) => name === 'wechat')) {
      db.exec("ALTER TABLE registrant_details ADD COLUMN wechat TEXT NOT NULL DEFAULT ''");
    }
    if (!all('PRAGMA table_info(connections)').some(({ name }) => name === 'exchangeMode')) {
      db.exec("ALTER TABLE connections ADD COLUMN exchangeMode TEXT CHECK(exchangeMode IN ('phone', 'wechat', 'both'))");
    }
    if (!all('PRAGMA table_info(sessions)').some(({ name }) => name === 'adminKey')) {
      db.exec('ALTER TABLE sessions ADD COLUMN adminKey TEXT');
    }
    if (!all('PRAGMA table_info(team_registration)').some(({ name }) => name === 'campusNumber')) {
      db.exec("ALTER TABLE team_registration ADD COLUMN campusNumber TEXT NOT NULL DEFAULT ''");
    }
    db.exec('DROP INDEX IF EXISTS connections_open');
  });

  function inviteCode() {
    let code;
    do {
      code = randomBytes(5).toString('hex').toUpperCase();
    } while (get('SELECT 1 FROM teams WHERE code = ?', code));
    return code;
  }

  const profile = (userId) => get('SELECT * FROM profiles WHERE userId = ?', userId);
  const registrationDetails = (userId) => get('SELECT name, gender, enrollmentYear, phone, wechat FROM registrant_details WHERE userId = ?', userId);
  const hasStudentId = (userId) => !!get('SELECT 1 FROM student_identifiers WHERE userId = ?', userId);
  const requireUnusedStudentId = (studentId, userId = 0) => {
    if (get('SELECT 1 FROM student_identifiers WHERE studentId = ? AND userId != ?', studentId, userId)) {
      throw new InputError('这个学号已登记，请用原账号登录。', 409);
    }
  };
  const membership = (userId) => get('SELECT * FROM memberships WHERE userId = ?', userId);
  const unreadMessages = (userId) => get('SELECT count(*) AS count FROM private_messages WHERE recipientId = ? AND readAt IS NULL', userId).count;
  const conversationPair = '(senderId = ? AND recipientId = ?) OR (senderId = ? AND recipientId = ?)';
  function messagePeer(userId, peerId) {
    if (userId === peerId) throw new InputError('不能给自己发私信。');
    if (!profile(userId)) throw new InputError('请先填写报名资料再使用私信。', 403);
    const peer = profile(peerId);
    if (peer) {
      const peerMembership = membership(peerId);
      if ((peerMembership && membership(userId)?.teamId === peerMembership.teamId) ||
          (!peerMembership && peer.visible) ||
          get(`SELECT 1 FROM private_messages WHERE ${conversationPair} LIMIT 1`, userId, peerId, peerId, userId) ||
          get(`SELECT 1 FROM connections WHERE status = 'accepted' AND (${conversationPair}) LIMIT 1`, userId, peerId, peerId, userId)) {
        return { id: peerId, name: peer.name };
      }
    }
    throw new InputError('无法开启与这位同学的私信。', 404);
  }
  const team = (teamId) => get('SELECT * FROM teams WHERE id = ? AND active = 1', teamId);
  const requireProfile = (userId, missingStudentIdMessage = '请先在组队偏好中填写学号。') => {
    const missing = missingRegistrationField({ profile: profile(userId), hasStudentId: hasStudentId(userId),
      registration: registrationDetails(userId) });
    if (missing) throw new InputError(missing === '学号' ? missingStudentIdMessage : `请先在组队偏好中填写${missing}。`, 409);
  };
  const requireUnassigned = (userId) => {
    if (membership(userId)) throw new InputError('你已经在一支队伍里。', 409);
  };
  const requireTeam = (teamId) => {
    const current = team(teamId);
    if (!current) throw new InputError('这支队伍已不存在。', 404);
    return current;
  };

  function saveExchangedContact(connectionId, userId, mode) {
    const details = registrationDetails(userId);
    if (!details?.phone) throw new InputError('请先在组队偏好中填写电话号码。', 409);
    const fields = exchangeModes[mode]?.fields;
    if (fields?.includes('wechat') && !details.wechat) {
      throw new InputError('请先在组队偏好中填写微信号。', 409);
    }
    const phone = !fields || fields.includes('phone') ? details.phone : '';
    const wechat = !fields || fields.includes('wechat') ? details.wechat : '';
    run(`INSERT INTO connection_contacts (connectionId, userId, phone, wechat) VALUES (?, ?, ?, ?)`,
      connectionId, userId, phone, wechat);
  }
  const requireCaptain = (userId, teamId) => {
    const current = requireTeam(teamId);
    if (current.captainId !== userId) throw new InputError('仅队长可以执行此操作。', 403);
    return current;
  };

  function readAdvisor(teamId) {
    const row = get('SELECT selection FROM team_advisors WHERE teamId = ?', teamId);
    if (!row) return null;
    const selection = JSON.parse(row.selection);
    if (selection.kind === 'custom') return selection;
    const advisor = advisorsById.get(selection.id);
    return advisor ? { kind: 'directory', ...advisor } : null;
  }

  function saveAdvisor(teamId, advisor) {
    if (advisor === undefined) return;
    if (advisor === null) {
      run('DELETE FROM team_advisors WHERE teamId = ?', teamId);
      return;
    }
    run(`INSERT INTO team_advisors (teamId, selection) VALUES (?, ?)
         ON CONFLICT(teamId) DO UPDATE SET selection = excluded.selection`, teamId, JSON.stringify(advisor));
  }

  function requireOpening(teamId, role) {
    option(role, roles, '分工');
    if (get('SELECT 1 FROM memberships WHERE teamId = ? AND role = ?', teamId, role)) {
      throw new InputError('该分工已有人负责，请刷新后选择其他空缺。', 409);
    }
  }

  function addMember(userId, teamId, role, requestId) {
    requireUnassigned(userId);
    requireOpening(teamId, role);
    run('INSERT INTO memberships (userId, teamId, role) VALUES (?, ?, ?)', userId, teamId, role);
    if (requestId) run("UPDATE requests SET status = 'accepted' WHERE id = ?", requestId);
    run(`UPDATE requests SET status = 'closed' WHERE status = 'pending'
         AND (userId = ? OR (teamId = ? AND role = ?))`, userId, teamId, role);
  }

  function publicTeam(row, teamMembers) {
    const { id, name, school, track, goal, collaboration, description, captainId, recruiting } = publicPreferences(row);
    return {
      id, name, school, track, goal, collaboration, description, captainId, recruiting: !!recruiting,
      members: teamMembers,
      completed: teamMembers.length === roles.length,
      openings: roles.filter((role) => !teamMembers.some((member) => member.role === role)),
    };
  }

  function getState(user, browse) {
    const savedProfile = user && profile(user.id);
    const viewer = user && {
      id: user.id, email: user.email, profile: savedProfile ? publicPreferences(savedProfile) : null,
      hasStudentId: hasStudentId(user.id),
      registration: savedProfile ? registrationDetails(user.id) ?? null : null,
      resume: get('SELECT filename FROM resumes WHERE userId = ?', user.id) ?? null,
    };
    if (!browse) return { viewer, teams: [], people: [], myTeam: null, requests: [], relatedTeams: [], connections: [], advisors: [] };
    const own = user ? membership(user.id) : null;
    const involvedTeams = user ? all('SELECT DISTINCT teamId FROM requests WHERE userId = ?', user.id) : [];
    const involvedIds = new Set(involvedTeams.map((row) => row.teamId));
    const members = new Map();
    for (const { teamId, ...member } of all(`SELECT m.teamId, m.userId, m.role, p.name,
          (? AND EXISTS (SELECT 1 FROM resumes r WHERE r.userId = m.userId)) AS hasResume
          FROM memberships m JOIN profiles p ON p.userId = m.userId ORDER BY m.userId`, Number(!!user))) {
      if (!members.has(teamId)) members.set(teamId, []);
      members.get(teamId).push(member);
    }
    let myTeam = null;
    const teams = [];
    const relatedTeams = [];
    for (const row of all('SELECT * FROM teams WHERE active = 1 ORDER BY id DESC')) {
      const item = publicTeam(row, members.get(row.id) ?? []);
      if (row.id === own?.teamId) {
        const contacts = all(`SELECT u.id AS userId, u.email FROM memberships m
          JOIN users u ON u.id = m.userId WHERE m.teamId = ? AND u.email NOT LIKE ?`, row.id, `%${internalEmailSuffix}`);
        myTeam = { ...item, contacts, advisor: readAdvisor(row.id), inviteCode: user.id === row.captainId ? row.code : null };
      }
      if (item.recruiting || item.completed) teams.push(item);
      if (involvedIds.has(row.id) && row.id !== own?.teamId) relatedTeams.push(item);
    }
    const people = all(`SELECT p.userId AS id, p.name, p.school, p.grade, p.major, p.role, p.track,
                          p.goal, p.availability, p.skills, p.bio,
                          (? AND EXISTS (SELECT 1 FROM resumes r WHERE r.userId = p.userId)) AS hasResume FROM profiles p
                       WHERE p.visible = 1 AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.userId = p.userId)
                       AND p.userId != ? ORDER BY p.userId DESC`, Number(!!user), user?.id ?? 0).map(publicPreferences);
    const requests = user ? all(`SELECT r.*, t.name AS teamName, p.name AS personName,
                      p.school AS personSchool, p.grade AS personGrade, p.major AS personMajor,
                      p.skills AS personSkills, p.bio AS personBio,
                      (t.captainId = ?) AS asCaptain
                 FROM requests r JOIN teams t ON t.id = r.teamId
                 JOIN profiles p ON p.userId = r.userId
                 WHERE r.userId = ? OR t.captainId = ? ORDER BY r.createdAt DESC, r.id DESC`,
    user.id, user.id, user.id) : [];
    const connections = user ? all(`SELECT c.id, c.senderId, c.recipientId, c.message, c.status, c.exchangeMode,
      p.name, CASE WHEN c.status = 'accepted' AND c.exchangeMode IS NULL AND u.email NOT LIKE ? THEN u.email END AS email,
      (origin.connectionId IS NOT NULL) AS sharesPhone, shared.phone, shared.wechat
      FROM connections c JOIN users u ON u.id = CASE WHEN c.senderId = ? THEN c.recipientId ELSE c.senderId END
      JOIN profiles p ON p.userId = u.id
      LEFT JOIN connection_contacts origin ON origin.connectionId = c.id AND origin.userId = c.senderId
      LEFT JOIN connection_contacts shared ON shared.connectionId = c.id AND shared.userId = u.id AND c.status = 'accepted'
      WHERE c.senderId = ? OR c.recipientId = ? ORDER BY c.createdAt DESC, c.id DESC`,
    `%${internalEmailSuffix}`, user.id, user.id, user.id) : [];
    if (myTeam) {
      myTeam.members = myTeam.members.map((member) => {
        if (member.userId === user.id) return member;
        const exchanges = connections.filter(({ senderId, recipientId }) =>
          senderId === member.userId || recipientId === member.userId);
        const accepted = exchanges.filter(({ status }) => status === 'accepted');
        const pending = exchanges.find(({ status }) => status === 'pending');
        return { ...member, contactExchange: {
          modes: availableExchangeModes(exchanges),
          phone: accepted.find(({ phone }) => phone)?.phone ?? '',
          wechat: accepted.find(({ wechat }) => wechat)?.wechat ?? '',
          pending: pending ? (pending.recipientId === user.id ? 'incoming' : 'outgoing') : null,
        } };
      });
    }
    return { viewer, teams, people, myTeam, requests, relatedTeams, connections, advisors: user ? advisorChoices : [] };
  }

  return {
    db, get, all, run, transaction, getState,
    unreadMessages,
    listConversations(userId) {
      const threads = all(`WITH exchanges AS (
        SELECT recipientId AS peerId, id, 0 AS unread FROM private_messages WHERE senderId = ?
        UNION ALL
        SELECT senderId AS peerId, id, readAt IS NULL FROM private_messages WHERE recipientId = ?
      ), summaries AS (
        SELECT peerId, max(id) AS latest, sum(unread) AS unread FROM exchanges GROUP BY peerId
      )
      SELECT p.userId AS id, p.name, m.createdAt, m.senderId, substr(m.body, 1, 120) AS preview, s.unread
        FROM summaries s JOIN private_messages m ON m.id = s.latest
        JOIN profiles p ON p.userId = s.peerId ORDER BY s.latest DESC`, userId, userId);
      return { threads };
    },
    readConversation(userId, peerId, { before, after }) {
      const peer = messagePeer(userId, peerId);
      const condition = before ? 'AND id < ?' : after ? 'AND id > ?' : '';
      const order = after ? 'ASC' : 'DESC';
      const batchSize = 40;
      const messages = all(`SELECT id, senderId, body, createdAt, CASE WHEN senderId = ? THEN clientId END AS clientId
        FROM private_messages
        WHERE (${conversationPair}) ${condition} ORDER BY id ${order} LIMIT ${batchSize + 1}`,
      userId, userId, peerId, peerId, userId, ...(condition ? [before ?? after] : []));
      const hasMore = messages.length > batchSize;
      if (hasMore) messages.pop();
      return { peer, viewerId: userId, messages: after ? messages : messages.reverse(), hasMore };
    },
    sendMessage(userId, peerId, input) {
      if (input.viewerId != null && input.viewerId !== userId) throw new InputError('登录账号已变更。', 403);
      const body = field(input.body, '私信内容', 1000);
      if (body.includes('\0')) throw new InputError('私信内容含有无效字符。');
      const clientId = field(input.clientId, '消息标识', 64);
      return transaction(() => {
        const existing = get('SELECT id, recipientId, body, createdAt FROM private_messages WHERE senderId = ? AND clientId = ?', userId, clientId);
        if (existing) {
          if (existing.recipientId !== peerId || existing.body !== body) throw new InputError('消息标识已使用。', 409);
          return { id: existing.id, createdAt: existing.createdAt };
        }
        messagePeer(userId, peerId);
        const now = Date.now();
        const { count } = get('SELECT count(*) AS count FROM private_messages WHERE senderId = ? AND createdAt > ?', userId, now - 60_000);
        if (count >= 30) throw new InputError('私信发送太频繁，请稍后再试。', 429);
        const { lastInsertRowid } = run(`INSERT INTO private_messages (senderId, recipientId, body, clientId, createdAt)
          VALUES (?, ?, ?, ?, ?)`, userId, peerId, body, clientId, now);
        return { id: Number(lastInsertRowid), createdAt: now };
      });
    },
    markConversationRead(userId, peerId, through) {
      run(`UPDATE private_messages SET readAt = ? WHERE recipientId = ? AND senderId = ?
        AND id <= ? AND readAt IS NULL`, Date.now(), userId, peerId, through);
      return { unreadMessages: unreadMessages(userId) };
    },
    registerStudent(body) {
      const { name, studentId } = studentCredentials(body);
      return transaction(() => {
        requireUnusedStudentId(studentId);
        const { lastInsertRowid } = run('INSERT INTO users (email, studentName) VALUES (?, ?)',
          `student-${randomUUID()}${internalEmailSuffix}`, name);
        run('INSERT INTO student_identifiers (userId, studentId) VALUES (?, ?)', lastInsertRowid, studentId);
        return Number(lastInsertRowid);
      });
    },
    findStudent(body) {
      const { name, studentId } = studentCredentials(body);
      const candidates = all(`SELECT u.id, ${studentNameSQL} AS name
        FROM student_identifiers s JOIN users u ON u.id = s.userId
        LEFT JOIN profiles p ON p.userId = s.userId LEFT JOIN registrant_details d ON d.userId = s.userId
        WHERE s.studentId = ?`, studentId);
      const matches = candidates.filter((entry) => entry.name?.normalize('NFC').toLowerCase() === name.toLowerCase());
      return matches.length === 1 ? matches[0].id : null;
    },
    listAdvisors() {
      return [...advisorsById.values()];
    },
    saveResume(userId, filename, pdf) {
      run(`INSERT INTO resumes (userId, filename, pdf) VALUES (?, ?, ?)
        ON CONFLICT(userId) DO UPDATE SET filename = excluded.filename, pdf = excluded.pdf`, userId, filename, pdf);
    },
    getResume(userId) {
      return get('SELECT filename, pdf FROM resumes WHERE userId = ?', userId);
    },
    removeResume(userId) {
      run('DELETE FROM resumes WHERE userId = ?', userId);
    },
    listStudentIds() {
      return all(`SELECT s.userId, ${studentNameSQL} AS name, p.grade, p.major, s.studentId
        FROM student_identifiers s JOIN users u ON u.id = s.userId
        LEFT JOIN profiles p ON p.userId = s.userId LEFT JOIN registrant_details d ON d.userId = s.userId
        ORDER BY name, s.userId`);
    },
    registrationOverview() {
      return transaction(() => {
        const teams = all(`SELECT t.id, t.name, t.captainId, t.track, t.recruiting,
          COALESCE(r.campusNumber, '') AS campusNumber,
          COALESCE(r.contestGroup, '本科组') AS contestGroup,
          COALESCE(r.remarks, '') AS remarks, COALESCE(r.clubRemarks, '') AS clubRemarks
          FROM teams t LEFT JOIN team_registration r ON r.teamId = t.id WHERE t.active = 1 ORDER BY t.id`);
        const participants = all(`SELECT p.userId, p.name AS nickname, p.major, p.grade, t.id AS teamId, m.role,
          COALESCE(d.name, '') AS name, COALESCE(d.gender, '') AS gender,
          COALESCE(s.studentId, '') AS studentId, COALESCE(d.enrollmentYear, '') AS enrollmentYear,
          COALESCE(d.phone, '') AS phone
          FROM profiles p LEFT JOIN memberships m ON m.userId = p.userId
          LEFT JOIN teams t ON t.id = m.teamId AND t.active = 1
          LEFT JOIN registrant_details d ON d.userId = p.userId
          LEFT JOIN student_identifiers s ON s.userId = p.userId
          ORDER BY p.userId`);
        const byTeam = new Map();
        const unassigned = [];
        for (const participant of participants) {
          if (participant.teamId === null) {
            unassigned.push(participant);
          } else {
            if (!byTeam.has(participant.teamId)) byTeam.set(participant.teamId, []);
            byTeam.get(participant.teamId).push(participant);
          }
        }
        const assignedNumbers = new Set(teams.map((team) => team.campusNumber));
        const roster = teams.map((team) => {
          const members = byTeam.get(team.id) ?? [];
          const order = (member) => member.userId === team.captainId ? -1 : roles.indexOf(member.role);
          members.sort((first, second) => order(first) - order(second));
          const systemNumber = String(team.id).padStart(3, '0');
          const campusNumber = team.campusNumber || (assignedNumbers.has(systemNumber) ? '' : systemNumber);
          return { ...team, campusNumber, members, advisor: readAdvisor(team.id), completed: members.length === roles.length };
        });
        const completedTeams = roster.filter((team) => team.completed).length;
        const inIncompleteTeams = roster.reduce((count, team) => count + (team.completed ? 0 : team.members.length), 0);
        const incompleteRegistrations = participants.filter((participant) => missingRegistrationField({
          profile: participant, hasStudentId: !!participant.studentId, registration: participant,
        })).length;
        return { teams: roster, unassigned, stats: {
          teams: roster.length, completedTeams, incompleteTeams: roster.length - completedTeams,
          participants: participants.length, incompleteRegistrations, unassigned: unassigned.length, inIncompleteTeams,
          notFormed: unassigned.length + inIncompleteTeams,
        } };
      });
    },
    saveTeamRegistration(teamId, body) {
      const group = field(body.contestGroup, '参赛组别', 32);
      const remarks = field(body.remarks, '备注', 500, false);
      const clubRemarks = field(body.clubRemarks, '数模社团成员备注', 500, false);
      transaction(() => {
        requireTeam(teamId);
        run(`INSERT INTO team_registration (teamId, contestGroup, remarks, clubRemarks) VALUES (?, ?, ?, ?)
          ON CONFLICT(teamId) DO UPDATE SET contestGroup = excluded.contestGroup,
          remarks = excluded.remarks, clubRemarks = excluded.clubRemarks`, teamId, group, remarks, clubRemarks);
      });
    },
    saveProfile(userId, body) {
      const studentId = field(body.studentId, '学号', 32, false);
      transaction(() => {
        if (!studentId && !hasStudentId(userId)) throw new InputError('请填写学号。');
        const visible = body.visible ?? Boolean(profile(userId)?.visible ?? !membership(userId));
        const values = profileValues({ ...body, visible });
        const registration = registrationValues({ ...registrationDetails(userId), ...body.registration }, values[0]);
        run(`INSERT INTO profiles (userId, name, school, role, track, goal, availability, skills, bio, visible, grade, major)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(userId) DO UPDATE SET name = excluded.name, school = excluded.school,
             role = excluded.role, track = excluded.track, goal = excluded.goal,
             availability = excluded.availability, skills = excluded.skills, bio = excluded.bio,
             visible = excluded.visible, grade = excluded.grade, major = excluded.major`, userId, ...values);
        if (studentId) {
          requireUnusedStudentId(studentId, userId);
          run(`INSERT INTO student_identifiers (userId, studentId) VALUES (?, ?)
               ON CONFLICT(userId) DO UPDATE SET studentId = excluded.studentId`, userId, studentId);
        }
        run(`INSERT INTO registrant_details (userId, name, gender, enrollmentYear, phone, wechat) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(userId) DO UPDATE SET name = excluded.name, gender = excluded.gender,
          enrollmentYear = excluded.enrollmentYear, phone = excluded.phone, wechat = excluded.wechat`, userId, ...registration);
        run('UPDATE users SET studentName = ? WHERE id = ? AND studentName IS NOT NULL', values[0], userId);
      });
    },
    createTeam(userId, body) {
      const values = teamValues(body);
      const role = option(body.role, roles, '队长分工');
      const advisor = advisorSelection(body.advisor, advisorsById);
      return transaction(() => {
        requireProfile(userId);
        requireUnassigned(userId);
        const { lastInsertRowid: teamId } = run(`INSERT INTO teams
          (captainId, name, school, track, goal, availability, description, code, recruiting)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, userId, ...values, inviteCode(), Number(body.recruiting === true));
        addMember(userId, teamId, role);
        saveAdvisor(teamId, advisor);
        return Number(teamId);
      });
    },
    editTeam(userId, teamId, body) {
      const values = teamValues(body);
      const advisor = advisorSelection(body.advisor, advisorsById);
      transaction(() => {
        requireCaptain(userId, teamId);
        run(`UPDATE teams SET name = ?, school = ?, track = ?, goal = ?, availability = ?,
          description = ?, recruiting = ? WHERE id = ?`, ...values, Number(body.recruiting === true), teamId);
        saveAdvisor(teamId, advisor);
        if (body.recruiting !== true) {
          run(`UPDATE requests SET status = 'closed'
               WHERE teamId = ? AND status = 'pending'`, teamId);
        }
      });
    },
    selectAdvisor(userId, teamId, advisorId) {
      transaction(() => {
        requireCaptain(userId, teamId);
        saveAdvisor(teamId, advisorSelection({ kind: 'directory', id: advisorId }, advisorsById));
      });
    },
    regenerateCode(userId, teamId) {
      transaction(() => {
        requireCaptain(userId, teamId);
        run('UPDATE teams SET code = ? WHERE id = ?', inviteCode(), teamId);
      });
    },
    joinByCode(userId, body) {
      const code = field(body.code, '邀请码', 20).toUpperCase();
      return transaction(() => {
        requireProfile(userId);
        const row = get('SELECT id FROM teams WHERE code = ? AND active = 1', code);
        if (!row) throw new InputError('邀请码无效或已更新。', 404);
        addMember(userId, row.id, body.role);
      });
    },
    leaveTeam(userId, teamId) {
      transaction(() => {
        const current = requireTeam(teamId);
        if (membership(userId)?.teamId !== teamId) throw new InputError('你不在这支队伍里。', 403);
        if (current.captainId === userId) throw new InputError('队长可以解散队伍。', 409);
        run('DELETE FROM memberships WHERE userId = ?', userId);
      });
    },
    removeMember(captainId, teamId, memberId) {
      transaction(() => {
        requireCaptain(captainId, teamId);
        if (memberId === captainId) throw new InputError('队长不能移出自己。', 409);
        const { changes } = run('DELETE FROM memberships WHERE teamId = ? AND userId = ?', teamId, memberId);
        if (!changes) throw new InputError('该队员已不在这支队伍。', 404);
      });
    },
    transferCaptain(captainId, teamId, memberId) {
      transaction(() => {
        requireCaptain(captainId, teamId);
        if (memberId === captainId) throw new InputError('请选择另一位队员。', 409);
        if (membership(memberId)?.teamId !== teamId) {
          throw new InputError('该队员已不在这支队伍。', 404);
        }
        run('UPDATE teams SET captainId = ? WHERE id = ?', memberId, teamId);
      });
    },
    changeMemberRole(captainId, teamId, memberId, body) {
      const role = option(body.role, roles, '分工');
      const previousRole = option(body.previousRole, roles, '原分工');
      const expectedOccupantId = body.expectedOccupantId;
      if (expectedOccupantId !== null && (!Number.isSafeInteger(expectedOccupantId) || expectedOccupantId < 1)) {
        throw new InputError('请重新选择分工。');
      }
      transaction(() => {
        requireCaptain(captainId, teamId);
        const member = membership(memberId);
        if (member?.teamId !== teamId) throw new InputError('该队员已不在这支队伍。', 404);
        if (member.role === role) return;
        const occupant = get('SELECT userId FROM memberships WHERE teamId = ? AND role = ?', teamId, role);
        if (member.role !== previousRole || (occupant?.userId ?? null) !== expectedOccupantId) {
          throw new InputError('队伍分工已有更新，请刷新后重试。', 409);
        }
        // Vacate the destination inside the transaction to satisfy the unique role constraint.
        if (occupant) run('DELETE FROM memberships WHERE teamId = ? AND userId = ?', teamId, occupant.userId);
        run('UPDATE memberships SET role = ? WHERE teamId = ? AND userId = ?', role, teamId, memberId);
        if (occupant) {
          run('INSERT INTO memberships (userId, teamId, role) VALUES (?, ?, ?)', occupant.userId, teamId, member.role);
        }
        run("UPDATE requests SET status = 'closed' WHERE teamId = ? AND role = ? AND status = 'pending'", teamId, role);
      });
    },
    disbandTeam(userId, teamId) {
      transaction(() => {
        requireCaptain(userId, teamId);
        run('UPDATE teams SET active = 0, recruiting = 0, code = NULL WHERE id = ?', teamId);
        run('DELETE FROM memberships WHERE teamId = ?', teamId);
        run("UPDATE requests SET status = 'closed' WHERE teamId = ? AND status = 'pending'", teamId);
      });
    },
    makeRequest(actorId, body) {
      const kind = option(body.kind, ['application', 'invitation'], '请求类型');
      const message = field(body.message, '留言', 240, false);
      const teamId = Number(body.teamId);
      const userId = kind === 'application' ? actorId : Number(body.userId);
      transaction(() => {
        requireProfile(actorId);
        const current = kind === 'application' ? requireTeam(teamId) : requireCaptain(actorId, teamId);
        if (!current.recruiting) throw new InputError('这支队伍暂停招募了。', 409);
        if (kind === 'invitation' && !profile(userId)?.visible) {
          throw new InputError('该队友当前没有公开招募名片。', 404);
        }
        requireUnassigned(userId);
        requireOpening(teamId, body.role);
        if (get("SELECT 1 FROM requests WHERE teamId = ? AND userId = ? AND status = 'pending'", teamId, userId)) {
          throw new InputError('你和这支队伍已有一条待处理的申请或邀请。', 409);
        }
        run(`INSERT INTO requests (teamId, userId, role, kind, message, createdAt)
             VALUES (?, ?, ?, ?, ?, ?)`, teamId, userId, body.role, kind, message, Date.now());
      });
    },
    resolveRequest(actorId, requestId, action) {
      option(action, ['accept', 'decline', 'withdraw'], '处理动作');
      transaction(() => {
        const request = get('SELECT * FROM requests WHERE id = ?', requestId);
        if (!request) throw new InputError('这条申请或邀请不存在。', 404);
        const current = requireTeam(request.teamId);
        const isApplication = request.kind === 'application';
        const sender = isApplication ? request.userId : current.captainId;
        const recipient = isApplication ? current.captainId : request.userId;
        if (actorId !== (action === 'withdraw' ? sender : recipient)) {
          throw new InputError('你无权处理这条申请或邀请。', 403);
        }
        if (request.status !== 'pending') throw new InputError('这条申请或邀请已处理。', 409);
        if (action === 'accept') {
          requireProfile(request.userId, isApplication ? '申请人需要先填写学号。' : undefined);
          addMember(request.userId, request.teamId, request.role, request.id);
          return;
        }
        run('UPDATE requests SET status = ? WHERE id = ?', action === 'decline' ? 'declined' : 'withdrawn', request.id);
      });
    },
    connect(senderId, recipientId, body) {
      if (senderId === recipientId) throw new InputError('不能向自己发起交换。');
      const message = field(body.message, '留言', 240, false);
      const mode = option(body.exchangeMode, Object.keys(exchangeModes), '交换项目');
      transaction(() => {
        requireProfile(senderId);
        const existing = all(`SELECT c.status, c.exchangeMode, (origin.connectionId IS NOT NULL) AS sharesPhone FROM connections c
          LEFT JOIN connection_contacts origin ON origin.connectionId = c.id AND origin.userId = c.senderId
          WHERE c.status IN ('pending', 'accepted')
          AND min(c.senderId, c.recipientId) = min(?, ?) AND max(c.senderId, c.recipientId) = max(?, ?)`,
        senderId, recipientId, senderId, recipientId);
        if (!availableExchangeModes(existing).includes(mode)) {
          throw new InputError('这个项目已交换，或已有一条待处理的申请。', 409);
        }
        if (!existing.length) {
          const recipient = profile(recipientId);
          const recipientMembership = membership(recipientId);
          const teammate = recipientMembership && membership(senderId)?.teamId === recipientMembership.teamId;
          if (!recipient || (!teammate && (!recipient.visible || recipientMembership))) {
            throw new InputError('该队友当前没有公开招募名片。', 404);
          }
        }
        const { lastInsertRowid } = run(`INSERT INTO connections (senderId, recipientId, message, exchangeMode, createdAt) VALUES (?, ?, ?, ?, ?)`,
          senderId, recipientId, message, mode, Date.now());
        saveExchangedContact(lastInsertRowid, senderId, mode);
      });
    },
    resolveConnection(actorId, connectionId, action) {
      option(action, ['accept', 'decline', 'withdraw'], '处理动作');
      transaction(() => {
        const request = get('SELECT * FROM connections WHERE id = ?', connectionId);
        if (!request) throw new InputError('这条交换申请不存在。', 404);
        if (actorId !== (action === 'withdraw' ? request.senderId : request.recipientId)) {
          throw new InputError('你无权处理这条交换申请。', 403);
        }
        if (request.status !== 'pending') throw new InputError('这条交换申请已处理。', 409);
        if (action === 'accept') {
          if (request.exchangeMode) requireProfile(actorId);
          if (get('SELECT 1 FROM connection_contacts WHERE connectionId = ? AND userId = ?', connectionId, request.senderId)) {
            saveExchangedContact(connectionId, actorId, request.exchangeMode);
          }
        }
        const status = { accept: 'accepted', decline: 'declined', withdraw: 'withdrawn' }[action];
        run('UPDATE connections SET status = ? WHERE id = ?', status, connectionId);
      });
    },
  };
}
