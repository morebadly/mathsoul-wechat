import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createApp } from './index.js';
import { makeAdminCredentials } from './admin-credentials.js';
import { exampleAdvisorsFile } from './advisors.js';
import { createAuth } from './auth.js';
import { demoAccounts, seedDemo } from './demo.js';
import { trackIncludes } from '../shared/options.js';

const testAdminPassword = 'fixture-admin-password';
const testAdminCredentials = await makeAdminCredentials('test-admin', testAdminPassword);

async function withDemo(run) {
  const { app, store } = createApp({ database: ':memory:', advisorPath: exampleAdvisorsFile,
    adminCredentials: testAdminCredentials });
  seedDemo(store);
  store.run('INSERT INTO users (email) VALUES (?)', 'observer@example.test');
  store.run(`INSERT INTO registrant_details (userId, name, gender, enrollmentYear, phone)
    SELECT userId, name, '其他', '2026', printf('%011d', userId) FROM profiles`);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}`;
    const client = (cookie) => async (path, method = 'GET', body, headers) => {
      const response = await fetch(url + '/api' + path, {
        method, headers: { ...(cookie && { cookie }), ...(body && { 'Content-Type': 'application/json' }), ...headers },
        body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body),
      });
      const type = response.headers.get('content-type') ?? '';
      const data = /spreadsheetml|application\/pdf/.test(type) ? new Uint8Array(await response.arrayBuffer()) : await response.json();
      return { status: response.status, data, disposition: response.headers.get('content-disposition'),
        cookie: response.headers.get('set-cookie')?.split(';')[0] };
    };
    const guest = client();
    const fixtureAuth = createAuth(store, {});
    const login = async (account) => {
      if (account === 'admin') {
        const result = await guest('/auth/admin', 'POST', { username: testAdminCredentials.username, password: testAdminPassword });
        assert.equal(result.status, 200);
        return client(result.cookie);
      }
      const address = account === 'observer' ? 'observer@example.test' : demoAccounts[account];
      let cookie;
      const { id } = store.get('SELECT id FROM users WHERE email = ?', address);
      fixtureAuth.createSession({ headers: {} }, { cookie: (name, value) => { cookie = `${name}=${value}`; } }, id);
      return client(cookie);
    };
    await run({ store, guest, login });
  } finally {
    await new Promise((done) => server.close(done));
    store.db.close();
  }
}

test('the teammate pool follows registration visibility and membership, and exposes public fields only', async () => {
  await withDemo(async ({ login }) => {
    const member = await login('member');
    const captain = await login('captain');
    const { viewer } = (await member('/state')).data;
    const findCard = async () => (await captain('/state')).data.people.find(p => p.id === viewer.id);
    const registration = { gender: '其他', enrollmentYear: '2026', phone: '00000000001', wechat: 'demo-test' };
    async function save(visible) {
      assert.equal((await member('/profile', 'PUT', { ...viewer.profile, name: '测试同学', visible, registration })).status, 200);
    }
    await save(false);
    assert.equal(await findCard(), undefined);
    await save(true);
    const card = await findCard();
    assert.equal(card.name, '测试同学');
    for (const field of ['studentId','email','phone','wechat','gender','enrollmentYear','registration']) assert.ok(!(field in card));
    assert.ok(!(await member('/state')).data.people.some(p => p.id === viewer.id));
    const { myTeam } = (await captain('/state')).data;
    assert.equal((await member('/teams/join', 'POST', {code:myTeam.inviteCode,role:'编程'})).status, 200);
    assert.equal(await findCard(), undefined);
  });
});

test('the captain approves an application and conflicting applications close', async () => {
  await withDemo(async ({ guest, login }) => {
    const captain = await login('captain');
    const member = await login('member');
    const team = (await captain('/state')).data.myTeam;
    const guestState = (await guest('/state')).data;
    assert.ok(!JSON.stringify(guestState).includes(team.inviteCode));
    assert.ok(!JSON.stringify(guestState).includes('@mcm.example'));
    const request = { kind: 'application', role: '编程', teamId: team.id };
    const other = (await member('/state')).data.teams.find((entry) => entry.id !== team.id && entry.openings.includes('编程'));
    assert.equal((await member('/requests', 'POST', request)).status, 200);
    assert.equal((await member('/requests', 'POST', request)).status, 409);
    assert.equal((await member('/requests', 'POST', { ...request, teamId: other.id })).status, 200);
    const entry = (await captain('/state')).data.requests[0];
    assert.equal((await member(`/requests/${entry.id}`, 'POST', { action: 'accept' })).status, 403);
    assert.equal((await captain(`/requests/${entry.id}`, 'POST', { action: 'accept' })).status, 200);
    const state = (await member('/state')).data;
    assert.equal(state.myTeam.id, team.id);
    assert.equal(state.myTeam.members.length, 3);
    assert.equal(state.myTeam.inviteCode, null);
    assert.deepEqual(state.requests.map(({ status }) => status).sort(), ['accepted', 'closed']);
    assert.equal(state.teams.find(({ id }) => id === team.id).completed, true);
  });
});

test('a rotated code expires and a seat can be occupied only once', async () => {
  await withDemo(async ({ login }) => {
    const captain = await login('captain');
    const member = await login('member');
    const oldTeam = (await captain('/state')).data.myTeam;
    assert.equal((await captain(`/teams/${oldTeam.id}/code`, 'POST')).status, 200);
    assert.equal((await member('/teams/join', 'POST', { code: oldTeam.inviteCode, role: '编程' })).status, 404);
    const current = (await captain('/state')).data.myTeam;
    const actual = { code: current.inviteCode, role: '编程' };
    const results = await Promise.all([member('/teams/join', 'POST', actual), member('/teams/join', 'POST', actual)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
    assert.equal((await captain('/state')).data.myTeam.members.length, 3);
    assert.equal((await member(`/teams/${current.id}/leave`, 'POST')).status, 200);
    assert.deepEqual((await captain('/state')).data.myTeam.openings, ['编程']);
  });
});

test('only the current captain can transfer captaincy to a teammate', async () => {
  await withDemo(async ({ guest, login }) => {
    const captain = await login('captain');
    const member = await login('member');
    const team = (await captain('/state')).data.myTeam;
    const memberId = (await member('/state')).data.viewer.id;
    const path = `/teams/${team.id}/captain`;
    assert.equal((await guest(path, 'PUT', { memberId })).status, 401);
    assert.equal((await member(path, 'PUT', { memberId })).status, 403);
    assert.equal((await captain(path, 'PUT', { memberId })).status, 404);
    assert.equal((await captain(path, 'PUT', { memberId: team.captainId })).status, 409);
    assert.equal((await member('/teams/join', 'POST', { code: team.inviteCode, role: '编程' })).status, 200);
    assert.equal((await captain(path, 'PUT', { memberId })).status, 200);
    const oldState = (await captain('/state')).data.myTeam;
    const newState = (await member('/state')).data.myTeam;
    assert.equal(newState.captainId, memberId);
    assert.equal(newState.inviteCode, team.inviteCode);
    assert.equal(oldState.inviteCode, null);
    assert.equal(oldState.members.find((entry) => entry.userId === team.captainId).role, '建模');
    assert.equal(newState.members.find((entry) => entry.userId === memberId).role, '编程');
    assert.equal((await captain(path, 'PUT', { memberId: team.captainId })).status, 403);
  });
});

test('only mutual consent exchanges submitted phone and WeChat details', async () => {
  await withDemo(async ({ guest, login, store }) => {
    const captain = await login('captain');
    const member = await login('member');
    const thirdParty = await login('admin');
    const captainState = (await captain('/state')).data;
    const team = captainState.myTeam;
    const memberState = (await member('/state')).data;
    const captainContact = { phone: '00010010001', wechat: 'demo_captain', gender: '男', enrollmentYear: '2024' };
    const memberContact = { phone: '00020020002', wechat: 'demo_member', gender: '女', enrollmentYear: '2025' };
    const endpoint = `/people/${memberState.viewer.id}/connect`;
    const exchange = { exchangeMode: 'both' };
    store.run('DELETE FROM registrant_details WHERE userId IN (?, ?)', captainState.viewer.id, memberState.viewer.id);
    assert.equal((await captain(endpoint, 'POST', {})).status, 400);
    assert.equal((await captain(endpoint, 'POST', exchange)).status, 409);
    assert.equal((await captain('/profile', 'PUT', { ...captainState.viewer.profile, registration: captainContact })).status, 200);
    assert.equal((await captain(endpoint, 'POST', exchange)).status, 200);
    const pending = (await member('/state')).data.connections[0];
    assert.equal(pending.email, null);
    assert.equal(pending.phone, null);
    assert.equal(pending.wechat, null);
    const accept = (client) => client(`/connections/${pending.id}`, 'POST', { action: 'accept' });
    assert.equal((await accept(captain)).status, 403);
    assert.equal((await accept(member)).status, 409);
    assert.equal((await member('/profile', 'PUT', { ...memberState.viewer.profile, visible: true, registration: memberContact })).status, 200);
    assert.equal((await accept(member)).status, 200);
    const toCaptain = (await captain('/state')).data.connections[0];
    assert.equal(toCaptain.email, null);
    assert.equal(toCaptain.phone, memberContact.phone);
    assert.equal(toCaptain.wechat, memberContact.wechat);
    const toMember = (await member('/state')).data.connections[0];
    assert.equal(toMember.phone, captainContact.phone);
    assert.equal(toMember.wechat, captainContact.wechat);
    for (const client of [guest, thirdParty]) {
      const { data } = await client('/state');
      assert.doesNotMatch(JSON.stringify(data), /00010010001|00020020002|demo_captain|demo_member/);
    }
    assert.equal((await member('/profile', 'PUT', { ...memberState.viewer.profile, visible: true,
      registration: { phone: '00030030003' } })).status, 200);
    assert.equal((await member('/state')).data.viewer.registration.wechat, memberContact.wechat);
    assert.equal((await captain('/state')).data.connections[0].phone, memberContact.phone);
    assert.equal((await captain(endpoint, 'POST', exchange)).status, 409);
    assert.equal((await captain('/requests', 'POST', {
      kind: 'invitation', teamId: team.id, userId: memberState.viewer.id, role: '编程',
    })).status, 200);
    const invitation = (await member('/state')).data.requests[0];
    assert.equal((await member(`/requests/${invitation.id}`, 'POST', { action: 'accept' })).status, 200);
    assert.equal((await member('/state')).data.myTeam.id, team.id);
  });
});

test('members of a completed team can exchange contacts without a public card', async () => {
  await withDemo(async ({ guest, login, store }) => {
    const captain = await login('captain');
    const member = await login('member');
    const outsider = await login('observer');
    const { myTeam, viewer: first } = (await captain('/state')).data;
    const { viewer: second } = (await member('/state')).data;
    const phone = '00000012345';
    store.run('UPDATE profiles SET visible = 0 WHERE userId = ?', first.id);
    assert.equal((await member(`/people/${first.id}/connect`, 'POST', { exchangeMode: 'phone' })).status, 404);
    assert.equal((await member('/teams/join', 'POST', { code: myTeam.inviteCode, role: '编程' })).status, 200);
    assert.equal((await member('/state')).data.myTeam.completed, true);
    assert.equal((await captain('/state')).data.people.some(({ id }) => id === second.id), false);
    store.run('UPDATE registrant_details SET phone = ? WHERE userId = ?', phone, second.id);
    const endpoint = `/people/${first.id}/connect`;
    assert.equal((await member(endpoint, 'POST', { exchangeMode: 'phone' })).status, 200);
    assert.equal((await member(endpoint, 'POST', { exchangeMode: 'phone' })).status, 409);

    const pending = (await captain('/state')).data.connections[0];
    assert.equal(pending.phone, null);
    assert.equal(pending.wechat, null);
    const resolution = `/connections/${pending.id}`;
    assert.equal((await outsider(resolution, 'POST', { action: 'accept' })).status, 403);

    const originalPhone = store.get('SELECT phone FROM registrant_details WHERE userId = ?', first.id).phone;
    store.run("UPDATE registrant_details SET phone = '' WHERE userId = ?", first.id);
    const missing = await captain(resolution, 'POST', { action: 'accept' });
    assert.equal(missing.status, 409);
    assert.match(missing.data.error, /电话号码/);
    store.run('UPDATE registrant_details SET phone = ? WHERE userId = ?', originalPhone, first.id);
    assert.equal((await captain(resolution, 'POST', { action: 'accept' })).status, 200);
    assert.equal((await captain('/state')).data.connections[0].phone, phone);
    assert.equal((await member('/state')).data.connections[0].phone, originalPhone);
    for (const client of [guest, outsider]) {
      assert.doesNotMatch(JSON.stringify((await client('/state')).data), new RegExp(phone));
    }
  });
});

test('private messages are isolated to participants and safely support retries and read cursors', async () => {
  await withDemo(async ({ guest, login, store }) => {
    const captain = await login('captain');
    const member = await login('member');
    const admin = await login('admin');
    const outsider = await login('observer');
    const { myTeam, viewer: first } = (await captain('/state')).data;
    const { viewer: second } = (await member('/state')).data;
    const toCaptain = `/messages/${first.id}`;
    const toMember = `/messages/${second.id}`;
    const input = { body: '  队内讨论\n请看第一题！  ', clientId: 'fixture-private-message-1' };
    assert.equal((await guest('/messages')).status, 401);
    assert.equal((await outsider(toCaptain)).status, 403);
    assert.equal((await member(toCaptain, 'POST', input)).status, 404);
    assert.equal((await captain(toMember, 'POST', { body: '打个招呼', clientId: 'opening-message' })).status, 200);
    assert.equal((await member('/teams/join', 'POST', { code: myTeam.inviteCode, role: '编程' })).status, 200);
    assert.equal((await member(toCaptain, 'POST', { ...input, body: '  ' })).status, 400);
    assert.equal((await member(toCaptain, 'POST', { ...input, body: 'a'.repeat(1001) })).status, 400);
    assert.equal((await member(toCaptain, 'POST', { ...input, viewerId: first.id })).status, 403);
    assert.equal((await member(toMember, 'POST', input)).status, 400);
    const results = await Promise.all([member(toCaptain, 'POST', input), member(toCaptain, 'POST', input)]);
    assert.equal(results[0].status, 200);
    assert.equal(results[1].data.id, results[0].data.id);
    assert.equal(results[1].data.createdAt, results[0].data.createdAt);
    assert.equal((await member(toCaptain, 'POST', { ...input, body: '不同的内容' })).status, 409);

    const thread = await captain(toMember);
    const { id } = thread.data.messages.at(-1);
    assert.equal(thread.data.messages.length, 2);
    assert.equal(thread.data.messages.at(-1).body, input.body.trim());
    assert.equal(thread.data.messages.at(-1).createdAt, results[0].data.createdAt);
    assert.equal(thread.data.messages.at(-1).clientId, null);
    assert.equal((await member(toCaptain)).data.messages.at(-1).clientId, input.clientId);
    assert.equal((await captain('/state')).data.unreadMessages, 1);
    assert.equal((await captain('/messages')).data.threads[0].unread, 1);
    assert.equal((await admin(toCaptain)).status, 403);
    assert.equal((await admin('/messages')).data.threads.length, 0);
    assert.equal((await outsider('/messages')).data.threads.length, 0);
    assert.equal((await outsider(toMember + '/read', 'POST', { through: id })).data.unreadMessages, 0);
    assert.equal((await captain('/messages/unread')).data.unreadMessages, 1);

    const later = await member(toCaptain, 'POST', { body: '下一条', clientId: 'fixture-private-message-2' });
    assert.equal((await captain(toMember + '/read', 'POST', { through: id })).data.unreadMessages, 1);
    assert.equal((await captain(toMember + '?after=' + id)).data.messages[0].id, later.data.id);
    assert.equal((await captain(toMember + '/read', 'POST', { through: later.data.id })).data.unreadMessages, 0);
    assert.equal((await member('/messages/unread')).data.unreadMessages, 1);
    assert.doesNotMatch(JSON.stringify((await admin('/state')).data), /队内讨论|下一条/);

    const seed = store.db.prepare(`INSERT INTO private_messages (senderId, recipientId, body, clientId, createdAt)
      VALUES (?, ?, '历史记录', ?, ?)`);
    for (let number = 0; number < 41; number++) seed.run(first.id, second.id, 'history-fixture-' + number, Date.now());
    const newest = (await captain(toMember)).data;
    assert.equal(newest.messages.length, 40);
    assert.equal(newest.hasMore, true);
    const history = (await captain(toMember + '?before=' + newest.messages[0].id)).data;
    assert.equal(history.messages.length, 4);
    assert.equal(history.hasMore, false);
    assert.ok(history.messages.at(-1).id < newest.messages[0].id);
  });
});

test('phone-only and WeChat-only exchanges hide unselected details', async () => {
  await withDemo(async ({ login }) => {
    const captain = await login('captain');
    const member = await login('member');
    const first = (await captain('/state')).data.viewer;
    const second = (await member('/state')).data.viewer;
    const endpoint = `/people/${second.id}/connect`;
    const request = (exchangeMode) => captain(endpoint, 'POST', { exchangeMode });
    assert.match((await request('wechat')).data.error, /微信号/);
    assert.equal((await captain('/profile', 'PUT', { ...first.profile,
      registration: { phone: '00070070007', wechat: 'example_captain' } })).status, 200);
    assert.equal((await request('wechat')).status, 200);
    let pending = (await member('/state')).data.connections[0];
    assert.equal(pending.exchangeMode, 'wechat');
    assert.equal(pending.wechat, null);
    assert.match((await member(`/connections/${pending.id}`, 'POST', { action: 'accept' })).data.error, /微信号/);
    assert.equal((await member('/profile', 'PUT', { ...second.profile, visible: true,
      registration: { phone: '00080080008', wechat: 'example_member' } })).status, 200);
    assert.equal((await member(`/connections/${pending.id}`, 'POST', { action: 'accept' })).status, 200);
    let received = (await captain('/state')).data.connections.find(({ id }) => id === pending.id);
    assert.deepEqual([received.phone, received.wechat, received.email], ['', 'example_member', null]);
    assert.equal((await request('wechat')).status, 409);

    assert.equal((await request('phone')).status, 200);
    pending = (await member('/state')).data.connections.find(({ status }) => status === 'pending');
    assert.equal((await member(`/connections/${pending.id}`, 'POST', { action: 'accept' })).status, 200);
    received = (await captain('/state')).data.connections.find(({ id }) => id === pending.id);
    assert.deepEqual([received.phone, received.wechat, received.email], ['00080080008', '', null]);
    assert.equal((await request('both')).status, 409);
  });
});

test('previous email exchanges can request phone sharing with separate consent', async () => {
  await withDemo(async ({ store, login }) => {
    const captain = await login('captain');
    const member = await login('member');
    const first = (await captain('/state')).data.viewer;
    const second = (await member('/state')).data.viewer;
    const legacy = store.run(`INSERT INTO connections (senderId, recipientId, message, status, createdAt)
      VALUES (?, ?, '', 'accepted', ?)`, first.id, second.id, Date.now() - 1000);
    await captain('/profile', 'PUT', { ...first.profile, registration: { phone: '00040040004', wechat: 'test_captain' } });
    await member('/profile', 'PUT', { ...second.profile, registration: { phone: '00050050005' } });
    const oldRecord = (await member('/state')).data.connections[0];
    assert.equal(oldRecord.email, first.email);
    assert.equal(oldRecord.sharesPhone, 0);
    assert.equal(oldRecord.phone, null);
    assert.equal(oldRecord.wechat, null);

    // The former recipient can start a new exchange even after the other user has joined a team.
    assert.equal((await member(`/people/${first.id}/connect`, 'POST', { exchangeMode: 'phone' })).status, 200);
    const pending = (await captain('/state')).data.connections[0];
    assert.equal(pending.phone, null);
    assert.equal((await captain(`/connections/${pending.id}`, 'POST', { action: 'accept' })).status, 200);
    const history = (await captain('/state')).data.connections;
    assert.equal(history[0].phone, '00050050005');
    assert.equal(history[0].wechat, '');
    assert.equal(history.find(({ id }) => id === Number(legacy.lastInsertRowid)).phone, null);
  });
});

test('collaboration choices replace old availability without inferring a choice for existing records', async () => {
  await withDemo(async ({ store, login }) => {
    const member = await login('member');
    const captain = await login('captain');
    const { viewer } = (await member('/state')).data;
    const { myTeam } = (await captain('/state')).data;
    store.run('UPDATE profiles SET availability = ? WHERE userId = ?', '晚间为主', viewer.id);
    store.run('UPDATE teams SET availability = ? WHERE id = ?', '周末为主', myTeam.id);

    assert.equal((await member('/state')).data.viewer.profile.collaboration, null);
    assert.equal((await captain('/state')).data.myTeam.collaboration, null);
    assert.equal((await member('/profile', 'PUT', { ...viewer.profile, collaboration: '晚间为主' })).status, 400);
    assert.equal((await member('/profile', 'PUT', { ...viewer.profile, collaboration: '线下协作' })).status, 200);
    assert.equal((await captain(`/teams/${myTeam.id}`, 'PUT', { ...myTeam, collaboration: '线上协作' })).status, 200);
    const updated = (await member('/state')).data;
    assert.equal(updated.viewer.profile.collaboration, '线下协作');
    assert.equal(updated.teams.find(({ id }) => id === myTeam.id).collaboration, '线上协作');
  });
});

test('one profile submission validates the required registration fields', async () => {
  await withDemo(async ({ login, store }) => {
    const member = await login('member');
    const captain = await login('captain');
    const { viewer } = (await member('/state')).data;
    const profile = { ...viewer.profile, name: '真实姓名测试', school: '其他学校', grade: ' 大四 ', major: ' 统计学 ', visible: true };
    store.run('DELETE FROM registrant_details WHERE userId = ?', viewer.id);
    assert.equal((await member('/profile', 'PUT', { ...profile, name: '' })).status, 400);
    assert.equal((await member('/profile', 'PUT', { ...profile, grade: '' })).status, 400);
    assert.equal((await member('/profile', 'PUT', { ...profile, major: '' })).status, 400);
    assert.equal((await member('/profile', 'PUT', profile)).status, 400);
    const registration = { gender: '女', enrollmentYear: '2025', phone: '00010000001' };
    for (const field of Object.keys(registration)) {
      assert.equal((await member('/profile', 'PUT', { ...profile, registration: { ...registration, [field]: '' } })).status, 400);
    }
    assert.equal((await member('/profile', 'PUT', { ...profile, registration: { ...registration, enrollmentYear: '25' } })).status, 400);
    const { myTeam } = (await captain('/state')).data;
    const join = { code: myTeam.inviteCode, role: '编程' };
    assert.match((await member('/teams/join', 'POST', join)).data.error, /性别/);
    assert.equal((await member('/profile', 'PUT', { ...profile, registration })).status, 200);
    const card = (await captain('/state')).data.people.find(({ id }) => id === viewer.id);
    assert.equal(card.school, '深圳北理莫斯科大学');
    assert.equal(card.name, '真实姓名测试');
    const saved = (await member('/state')).data.viewer.registration;
    assert.deepEqual(saved, { name: card.name, ...registration, wechat: '' });
    assert.equal(card.grade, '大四');
    assert.equal(card.major, '统计学');
  });
});

test('only the captain can remove a teammate and reopen their role', async () => {
  await withDemo(async ({ guest, login }) => {
    const captain = await login('captain');
    const member = await login('member');
    const { myTeam: team } = (await captain('/state')).data;
    const { viewer } = (await member('/state')).data;
    assert.equal((await member('/teams/join', 'POST', { code: team.inviteCode, role: '编程' })).status, 200);
    const captainPath = `/teams/${team.id}/members/${team.captainId}`;
    const memberPath = `/teams/${team.id}/members/${viewer.id}`;
    assert.equal((await guest(memberPath, 'DELETE')).status, 401);
    assert.equal((await member(captainPath, 'DELETE')).status, 403);
    assert.equal((await captain(captainPath, 'DELETE')).status, 409);
    assert.equal((await captain(memberPath, 'DELETE')).status, 200);

    const captainState = (await captain('/state')).data;
    assert.equal(captainState.myTeam.members.length, 2);
    assert.deepEqual(captainState.teams.find(({ id }) => id === team.id).openings, ['编程']);
    assert.equal((await member('/state')).data.myTeam, null);
    assert.equal((await captain(memberPath, 'DELETE')).status, 404);
  });
});

test('specific problem and award targets can be selected for profiles and teams', async () => {
  await withDemo(async ({ store, login }) => {
    const member = await login('member');
    const captain = await login('captain');
    const { viewer } = (await member('/state')).data;
    const { myTeam: team } = (await captain('/state')).data;
    store.run('UPDATE profiles SET goal = ? WHERE userId = ?', '冲刺获奖', viewer.id);
    store.run('UPDATE teams SET goal = ? WHERE id = ?', '冲刺获奖', team.id);
    assert.equal((await member('/state')).data.viewer.profile.goal, null);
    assert.equal((await captain('/state')).data.myTeam.goal, null);

    const profile = { ...viewer.profile, track: 'A题', goal: '冲刺 O 奖', visible: true };
    assert.equal((await member('/profile', 'PUT', { ...profile, track: 'G题' })).status, 400);
    assert.equal((await member('/profile', 'PUT', { ...profile, goal: '冲刺获奖' })).status, 400);
    assert.equal((await member('/profile', 'PUT', profile)).status, 200);
    assert.equal((await captain(`/teams/${team.id}`, 'PUT',
      { ...team, track: 'F题', goal: '冲刺 H 奖' })).status, 200);

    const updatedProfile = (await member('/state')).data.viewer.profile;
    const updatedTeam = (await captain('/state')).data.myTeam;
    assert.equal(updatedProfile.track, 'A题');
    assert.equal(updatedProfile.goal, '冲刺 O 奖');
    assert.equal(updatedTeam.track, 'F题');
    assert.equal(updatedTeam.goal, '冲刺 H 奖');
    assert.equal(trackIncludes('MCM', updatedProfile.track), true);
    assert.equal(trackIncludes('MCM', updatedTeam.track), false);
    assert.equal(trackIncludes('ICM', updatedTeam.track), true);
    assert.equal(trackIncludes('D题', updatedTeam.track), false);
  });
});

test('student IDs are required for profiles and are readable only by configured administrators', async () => {
  await withDemo(async ({ store, guest, login }) => {
    assert.equal((await guest('/auth/demo', 'POST', { account: 'captain' })).status, 404);
    const invalidAdmin = await guest('/auth/admin', 'POST', { username: testAdminCredentials.username, password: 'wrong' });
    assert.equal(invalidAdmin.status, 401);
    assert.equal(invalidAdmin.cookie, undefined);
    const captain = await login('captain');
    const member = await login('member');
    const admin = await login('admin');
    const { viewer, myTeam } = (await captain('/state')).data;
    store.run('DELETE FROM student_identifiers WHERE userId = ?', viewer.id);
    assert.equal((await captain('/state')).data.viewer.hasStudentId, false);
    assert.equal((await captain('/profile', 'PUT', viewer.profile)).status, 400);
    const memberId = (await member('/state')).data.viewer.id;
    const invitation = await captain('/requests', 'POST', {
      kind: 'invitation', teamId: myTeam.id, userId: memberId, role: '编程',
    });
    assert.equal(invitation.status, 409);
    assert.match(invitation.data.error, /学号/);

    const studentId = '0099-DEMO-TEST';
    const saved = await captain('/profile', 'PUT', { ...viewer.profile, studentId, isAdmin: true });
    assert.equal(saved.status, 200);
    assert.ok(!JSON.stringify(saved.data).includes(studentId));
    assert.equal((await captain('/profile', 'PUT', { ...viewer.profile, studentId: '' })).status, 200);

    const captainState = (await captain('/state')).data;
    assert.equal(captainState.viewer.hasStudentId, true);
    assert.equal(captainState.viewer.isAdmin, false);
    assert.equal((await admin('/state')).data.viewer.isAdmin, true);
    const legacySignIn = await guest('/auth/login', 'POST', { name: captainState.viewer.profile.name, studentId });
    assert.equal(legacySignIn.status, 200);
    assert.ok(legacySignIn.cookie);
    for (const client of [guest, captain, admin]) {
      const state = (await client('/state')).data;
      assert.doesNotMatch(JSON.stringify(state), /0099-DEMO-TEST|DEMO-MEMBER/);
    }

    assert.equal((await guest('/admin/students')).status, 401);
    assert.equal((await captain('/admin/students')).status, 403);
    const roster = await admin('/admin/students');
    assert.equal(roster.status, 200);
    assert.equal(roster.data.students.find(({ userId }) => userId === viewer.id).studentId, studentId);
  });
});

test('a captain can move a teammate to an opening and swap occupied roles atomically', async () => {
  await withDemo(async ({ guest, login }) => {
    const captain = await login('captain');
    const applicant = await login('member');
    const { myTeam: team } = (await captain('/state')).data;
    const teammate = team.members.find(({ role }) => role === '论文');
    const teammatePath = `/teams/${team.id}/members/${teammate.userId}/role`;
    const captainPath = `/teams/${team.id}/members/${team.captainId}/role`;
    const move = { role: '编程', previousRole: '论文', expectedOccupantId: null };

    assert.equal((await guest(teammatePath, 'PUT', move)).status, 401);
    assert.equal((await applicant(teammatePath, 'PUT', move)).status, 403);
    assert.equal((await applicant('/requests', 'POST', { kind: 'application', teamId: team.id, role: '编程' })).status, 200);
    assert.equal((await captain(teammatePath, 'PUT', move)).status, 200);
    const moved = (await captain('/state')).data;
    assert.deepEqual(moved.myTeam.openings, ['论文']);
    assert.equal(moved.requests[0].status, 'closed');

    const swap = { role: '编程', previousRole: '建模', expectedOccupantId: teammate.userId };
    assert.equal((await captain(captainPath, 'PUT', { ...swap, expectedOccupantId: null })).status, 409);
    assert.equal((await captain(captainPath, 'PUT', swap)).status, 200);
    assert.equal((await captain(captainPath, 'PUT', swap)).status, 200);
    const swapped = (await captain('/state')).data.myTeam;
    assert.equal(swapped.captainId, team.captainId);
    assert.equal(swapped.members.find(({ userId }) => userId === team.captainId).role, '编程');
    assert.equal(swapped.members.find(({ userId }) => userId === teammate.userId).role, '建模');
    assert.deepEqual(swapped.openings, ['论文']);
  });
});

test('a captain can choose a directory advisor or add a custom advisor for their team', async () => {
  await withDemo(async ({ guest, login }) => {
    const owner = await login('member');
    const teammate = await login('captain');
    const available = (await owner('/state')).data.advisors;
    assert.ok(available.length >= 2);
    assert.ok(available.every((advisor) => !Object.hasOwn(advisor, 'contacts')));
    assert.deepEqual((await guest('/state')).data.advisors, []);
    assert.equal((await guest('/advisors')).status, 401);
    const directory = await owner('/advisors');
    assert.equal(directory.status, 200);
    assert.deepEqual(directory.data.advisors.map(({ id }) => id), available.map(({ id }) => id));
    assert.equal(directory.data.advisors[0].guidance, available[0].guidance);
    assert.deepEqual(directory.data.advisors[0].contacts, [{ label: '演示邮箱', value: 'advisor@example.test' }]);

    const draft = { name: '导师功能测试队', school: '测试学校', role: '编程', track: 'C题',
      goal: '扎实完赛', collaboration: '线上协作', description: '测试队伍', recruiting: true };
    const unknown = await owner('/teams', 'POST', { ...draft, advisor: { kind: 'directory', id: 'unknown' } });
    assert.equal(unknown.status, 400);
    assert.equal((await owner('/state')).data.myTeam, null);
    const created = await owner('/teams', 'POST', { ...draft, advisor: { kind: 'directory', id: 'demo-advisor-modeling' } });
    assert.equal(created.status, 200);
    const teamId = created.data.teamId;
    const selected = (await owner('/state')).data.myTeam;
    assert.equal(selected.advisor.name, '张示例老师');
    assert.ok(selected.advisor.contacts.length > 0);
    const observer = await login('observer');
    assert.equal((await observer('/state')).data.teams.find(({ id }) => id === teamId).advisor, undefined);

    const custom = { kind: 'custom', name: ' 王老师 ', department: '测试研究院',
      title: '讲师', focus: '调研与建模', contact: 'faculty@example.test' };
    assert.equal((await teammate(`/teams/${teamId}`, 'PUT', { ...draft, advisor: custom })).status, 403);
    assert.equal((await owner(`/teams/${teamId}`, 'PUT', { ...draft, advisor: { kind: 'custom', name: '  ' } })).status, 400);
    assert.equal((await owner(`/teams/${teamId}`, 'PUT', { ...draft, advisor: custom })).status, 200);
    assert.equal((await owner(`/teams/${teamId}`, 'PUT', draft)).status, 200);
    assert.equal((await owner('/state')).data.myTeam.advisor.name, '王老师');
    assert.deepEqual((await owner('/advisors')).data.advisors, directory.data.advisors);

    const formerTeamId = (await teammate('/state')).data.myTeam.id;
    assert.equal((await teammate(`/teams/${formerTeamId}/disband`, 'POST')).status, 200);
    assert.equal((await teammate('/teams/join', 'POST', { code: selected.inviteCode, role: '论文' })).status, 200);
    const assigned = (await teammate('/state')).data.myTeam.advisor;
    assert.equal(assigned.contact, custom.contact);
    assert.equal(assigned.focus, custom.focus);

    const choose = (client, id) => client(`/teams/${teamId}/advisor`, 'PUT', { id });
    assert.equal((await choose(guest, available[0].id)).status, 401);
    assert.equal((await choose(teammate, available[0].id)).status, 403);
    assert.equal((await choose(owner, available[0].id)).status, 200);
    assert.equal((await choose(owner, available[1].id)).status, 200);
    assert.equal((await choose(owner, 'missing')).status, 400);
    const afterSwitch = (await teammate('/state')).data.myTeam;
    assert.equal(afterSwitch.advisor.id, available[1].id);
    assert.equal(afterSwitch.description, draft.description);
    assert.equal(afterSwitch.recruiting, true);

    assert.equal((await owner(`/teams/${teamId}`, 'PUT', { ...draft, advisor: null })).status, 200);
    assert.equal((await owner('/state')).data.myTeam.advisor, null);
  });
});

test('admin exports full and partial teams together and people without a team separately', async () => {
  await withDemo(async ({ store, guest, login }) => {
    const captain = await login('captain');
    const member = await login('member');
    const admin = await login('admin');
    const { myTeam: team } = (await captain('/state')).data;
    const { viewer } = (await member('/state')).data;
    const name = '报名测试成员';
    const registration = { gender: '女', enrollmentYear: '2025', phone: '00123456789', wechat: 'demo_export_member' };
    assert.equal((await member('/profile', 'PUT', {
      ...viewer.profile, name, studentId: '00000123', visible: true, registration,
    })).status, 200);
    assert.equal((await member('/state')).data.viewer.registration.name, name);
    assert.doesNotMatch(JSON.stringify((await captain('/state')).data), /00123456789|00000123|demo_export_member/);
    assert.equal((await member('/teams/join', 'POST', { code: team.inviteCode, role: '编程' })).status, 200);
    assert.equal((await captain(`/teams/${team.id}`, 'PUT', {
      ...team, recruiting: false, advisor: { kind: 'directory', id: 'demo-advisor-modeling' },
    })).status, 200);
    const observer = await login('observer');
    const listing = (await observer('/state')).data.teams.find(({ id }) => id === team.id);
    assert.equal(listing.completed, true);
    assert.equal(listing.recruiting, false);
    assert.ok(listing.members.some((entry) => entry.name === name));
    assert.doesNotMatch(JSON.stringify(listing), /00123456789|00000123|demo_export_member/);
    assert.doesNotMatch(JSON.stringify((await captain('/state')).data.myTeam), /00123456789|00000123|demo_export_member/);

    assert.equal((await guest('/admin/teams')).status, 401);
    assert.equal((await member('/admin/teams')).status, 403);
    assert.equal((await captain('/admin/teams/export.xlsx')).status, 403);
    assert.equal((await guest('/admin/unassigned/export.xlsx')).status, 401);
    assert.equal((await member('/admin/unassigned/export.xlsx')).status, 403);
    assert.equal((await captain(`/admin/teams/${team.id}/registration`, 'PUT', {})).status, 403);
    const notes = { contestGroup: '本科组', remarks: '=1+1', clubRemarks: '社团已核对' };
    assert.equal((await admin(`/admin/teams/${team.id}/registration`, 'PUT', notes)).status, 200);
    store.run('UPDATE registrant_details SET enrollmentYear = ? WHERE userId = (SELECT id FROM users WHERE email = ?)',
      '', 'candidate2@mcm.example');
    const overview = (await admin('/admin/teams')).data;
    assert.equal(overview.stats.completedTeams, 1);
    assert.equal(overview.stats.incompleteRegistrations, 1);
    assert.equal(overview.stats.notFormed, overview.stats.unassigned + overview.stats.inIncompleteTeams);
    const row = overview.teams.find(({ id }) => id === team.id);
    assert.equal(row.members.length, 3);
    assert.equal(row.members[0].userId, team.captainId);
    assert.equal(row.clubRemarks, notes.clubRemarks);
    assert.equal(overview.stats.participants, store.get('SELECT COUNT(*) AS count FROM profiles').count);

    const downloaded = await admin('/admin/teams/export.xlsx');
    assert.equal(downloaded.status, 200);
    assert.match(downloaded.disposition, /attachment/);
    const files = unzipSync(downloaded.data);
    assert.match(strFromU8(files['xl/workbook.xml']), /参赛队导入表.*未入队同学/s);
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    const headers = [...sheet.match(/<row r="1"[^>]*>(.*?)<\/row>/s)[1]
      .matchAll(/<t[^>]*>(.*?)<\/t>/gs)].map(([, text]) => text);
    assert.deepEqual(headers, [
      '参赛年份', '校内编号', '学校名称', '参赛组别', '姓名1', '性别1', '专业1', '学号1', '入学年份1', '电话1',
      '姓名2', '性别2', '专业2', '学号2', '入学年份2', '电话2', '姓名3', '性别3', '专业3', '学号3', '入学年份3', '电话3',
      '导师姓名', '导师联系方式', '备注', '数模社团成员备注',
    ]);
    const teamRow = overview.teams.indexOf(row) + 2;
    const expectedCells = { K: name, L: registration.gender, M: viewer.profile.major, N: '00000123',
      O: registration.enrollmentYear, P: registration.phone, W: '张示例老师', X: 'advisor@example.test' };
    for (const [column, value] of Object.entries(expectedCells)) {
      assert.ok(sheet.includes(`<c r="${column}${teamRow}" t="inlineStr"><is><t xml:space="preserve">${value}</t>`));
    }
    assert.doesNotMatch(sheet, /demo_export_member/);
    assert.match(sheet, /<t xml:space="preserve">=1\+1<\/t>/);
    assert.doesNotMatch(sheet, /<f[\s>]/);
    const partialTeam = overview.teams.find(({ members }) => members.length === 1);
    const partialRow = overview.teams.indexOf(partialTeam) + 2;
    for (const col of ['K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V']) {
      assert.ok(sheet.includes(`<c r="${col}${partialRow}"/>`));
    }
    const unassigned = strFromU8(files['xl/worksheets/sheet2.xml']);
    assert.equal(unassigned.match(/<row r="1"[^>]*>(.*?)<\/row>/s)[1], sheet.match(/<row r="1"[^>]*>(.*?)<\/row>/s)[1]);
    assert.equal([...unassigned.matchAll(/<row r=/g)].length, overview.stats.unassigned + 1);
    assert.match(unassigned, /DEMO-CANDIDATE2/);
    assert.doesNotMatch(unassigned, /00000123|报名测试成员/);
    assert.doesNotMatch(sheet, /DEMO-CANDIDATE2/);
    const solo = await admin('/admin/unassigned/export.xlsx');
    assert.equal(solo.status, 200);
    const soloFiles = unzipSync(solo.data);
    assert.equal(strFromU8(soloFiles['xl/worksheets/sheet1.xml']), unassigned);
    assert.equal(soloFiles['xl/worksheets/sheet2.xml'], undefined);
  });
});

test('participants can manage their own resume and signed-in peers can view it', async () => {
  await withDemo(async ({ guest, login }) => {
    const owner = await login('member');
    const peer = await login('captain');
    const { viewer } = (await owner('/state')).data;
    const pdf = Buffer.from('%PDF-1.7\n% Fixture\n%%EOF\n');
    const headers = { 'Content-Type': 'application/pdf', 'X-Resume-Name': encodeURIComponent('队友简历.pdf') };
    const route = `/resumes/${viewer.id}`;
    assert.equal((await guest('/profile/resume', 'PUT', pdf, headers)).status, 401);
    assert.equal((await owner('/profile/resume', 'PUT', Buffer.from('invalid'), headers)).status, 400);
    assert.equal((await peer(route)).status, 404);

    assert.equal((await owner('/profile/resume', 'PUT', pdf, headers)).status, 200);
    assert.equal((await owner('/state')).data.viewer.resume.filename, '队友简历.pdf');
    assert.equal((await peer('/state')).data.people.find(({ id }) => id === viewer.id).hasResume, 1);
    assert.deepEqual((await guest('/state')).data.people, []);
    assert.equal((await guest(route)).status, 401);
    const viewed = await peer(route);
    assert.equal(viewed.status, 200);
    assert.match(viewed.disposition, /^inline;.*filename\*=UTF-8''%/);
    assert.deepEqual(Buffer.from(viewed.data), pdf);

    const replacement = Buffer.from('%PDF-2.0\n% Replacement\n%%EOF\n');
    assert.equal((await owner('/profile/resume', 'PUT', replacement, headers)).status, 200);
    assert.equal((await peer('/profile/resume', 'DELETE')).status, 200);
    assert.deepEqual(Buffer.from((await peer(route)).data), replacement);
    const { myTeam } = (await peer('/state')).data;
    assert.equal((await owner('/teams/join', 'POST', { code: myTeam.inviteCode, role: '编程' })).status, 200);
    assert.equal((await peer('/state')).data.myTeam.members.find(({ userId }) => userId === viewer.id).hasResume, 1);
    assert.equal((await owner('/profile/resume', 'DELETE')).status, 200);
    assert.equal((await peer(route)).status, 404);
  });
});
