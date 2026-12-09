import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { exampleAdvisorsFile } from './advisors.js';
import { createApp } from './index.js';
import { createOpportunities } from './opportunities.js';

async function localApi(t) {
  const { app, store } = createApp({ database: ':memory:', advisorPath: exampleAdvisorsFile });
  const http = app.listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(async () => {
    await new Promise((done) => http.close(done));
    store.db.close();
  });
  return 'http://127.0.0.1:' + http.address().port;
}

function miniProgram(origin, beforeResponse) {
  const storage = new Map();
  const modules = new Map();
  const actionSheets = [];
  const wx = {
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: (key) => storage.delete(key),
    showToast() {},
    showModal: ({ success }) => success({ confirm: true }),
    showActionSheet: ({ itemList, success }) => {
      actionSheets.push(Array.from(itemList));
      success({ tapIndex: 0 });
    },
    async request({ url, method, data, header, success, fail }) {
      try {
        const response = await fetch(origin + new URL(url).pathname + new URL(url).search, {
          method, headers: { ...header, referer: 'https://servicewechat.com/test/devtools/page-frame.html' },
          body: data && JSON.stringify(data),
        });
        const result = await response.json();
        if (beforeResponse) await beforeResponse({ url, method });
        success({ statusCode: response.status, data: result });
      } catch (error) { fail(error); }
    },
  };
  function load(path) {
    if (modules.has(path)) return modules.get(path);
    const module = { exports: {} };
    const context = { wx, module, setTimeout, clearTimeout, require: (name) => load(resolve(path, '..', name + '.js')),
      Page: (page) => { module.exports = { ...page, data: structuredClone(page.data),
        setData(values) {
          for (const [key, value] of Object.entries(values)) {
            const keys = key.replace(/\[(\d+)\]/g, '.$1').split('.');
            const property = keys.pop();
            const target = keys.reduce((parent, segment) => parent[segment], this.data);
            target[property] = value;
          }
        },
      }; },
    };
    runInNewContext(readFileSync(path, 'utf8'), context, { filename: path });
    modules.set(path, module.exports);
    return module.exports;
  }
  const root = fileURLToPath(new URL('../miniprogram/', import.meta.url));
  return { page: (name) => load(resolve(root, 'pages', name, 'index.js')),
    api: load(resolve(root, 'utils', 'api.js')), storage, actionSheets };
}

const submit = (value) => ({ detail: { value } });
const tap = (dataset) => ({ currentTarget: { dataset } });

test('native registration, advisor selection and captain transfer share the website backend', async (t) => {
  const origin = await localApi(t);
  const captain = miniProgram(origin);
  const member = miniProgram(origin);
  const alice = { name: '小程序测试甲', studentId: '000999001' };
  const bob = { name: 'Тестовый Участник', studentId: '000999002' };
  for (const [client, identity, role, phone] of [[captain, alice, '建模', '00000000001'],
    [member, bob, '编程', '00000000002']]) {
    const profile = client.page('profile');
    await profile.onShow();
    profile.toggleAuth();
    await profile.login(submit(identity));
    assert.equal(profile.data.error, '');
    assert.equal(profile.data.viewer.username, identity.name);
    assert.equal(profile.data.viewer.hasStudentId, true);
    assert.doesNotMatch(JSON.stringify(profile.data.viewer), new RegExp(identity.studentId));
    for (const [field, value] of Object.entries({ gender: '其他', role, track: 'A题', goal: '初次体验',
      collaboration: '线上协作' })) {
      const index = profile.data.options.findIndex((option) => option.key === field);
      const selected = profile.data.options[index].values.indexOf(value);
      profile.pick({ ...tap({ index }), ...submit(selected) });
    }
    await profile.save(submit({ name: identity.name, major: '数学', grade: '大二', enrollmentYear: '2025', phone }));
    assert.equal(profile.data.error, '');
    assert.equal(profile.data.viewer.registration.phone, phone);
  }
  const team = captain.page('team');
  await team.onShow();
  team.selectAdvisor(submit(team.data.advisorEntries.findIndex((entry) => entry?.id === 'demo-advisor-modeling')));
  await team.save(submit({ name: '小程序测试队', school: team.data.form.school, description: '原生页面集成测试' }));
  assert.equal(team.data.error, '');
  assert.equal(team.data.team.advisor.name, '张示例老师');
  const { inviteCode } = team.data.team;
  const memberTeam = member.page('team');
  memberTeam.onLoad({ code: inviteCode });
  await memberTeam.onShow();
  await memberTeam.join();
  assert.equal(memberTeam.data.error, '');
  assert.equal(memberTeam.data.team.members.length, 2);
  await team.transfer(tap({ id: memberTeam.data.viewer.id, name: bob.name }));
  assert.equal(team.data.error, '');
  assert.equal(team.data.captain, false);
  await memberTeam.onShow();
  assert.equal(memberTeam.data.captain, true);
  await assert.rejects(member.api.request('/admin/students'), /仅管理员/);

  const [token] = member.storage.values();
  const web = await fetch(origin + '/api/auth/login', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bob) });
  assert.equal(web.status, 200);
  const cookie = web.headers.get('set-cookie').split(';')[0];
  const browser = await fetch(origin + '/api/state', { headers: { cookie } }).then((response) => response.json());
  assert.equal(browser.myTeam.id, memberTeam.data.team.id);
  assert.equal(browser.viewer.id, memberTeam.data.viewer.id);
  const invalidCookie = await fetch(origin + '/api/state', { headers: { cookie: 'mcm_session=' + token } })
    .then((response) => response.json());
  assert.equal(invalidCookie.viewer, null);
  const signOutFromAnotherOrigin = await fetch(origin + '/api/auth/logout', { method: 'POST',
    headers: { cookie, origin: 'https://other.example' } });
  assert.equal(signOutFromAnotherOrigin.status, 403);
  await member.api.signOut();
  const revoked = await fetch(origin + '/api/state', { headers: { authorization: 'Bearer ' + token } })
    .then((response) => response.json());
  assert.equal(revoked.viewer, null);
  await member.api.signIn('login', bob);
  assert.equal((await member.api.request('/state')).viewer.id, browser.viewer.id);
});

test('native teammates exchange selected contact details through the team and inbox pages', async (t) => {
  const origin = await localApi(t);
  const captain = miniProgram(origin);
  const teammate = miniProgram(origin);
  const third = miniProgram(origin);
  const profiles = [[captain, '测试队长', '000999003', '建模', '00000000303', 'captain_fixture'],
    [teammate, '测试队员甲', '000999004', '编程', '00000000404', 'teammate_fixture'],
    [third, '测试队员乙', '000999005', '论文', '00000000505', 'third_fixture']];
  const preferences = { track: 'A题', goal: '初次体验', collaboration: '线上协作' };
  for (const [client, name, studentId, role, phone, wechat] of profiles) {
    await client.api.signIn('register', { name, studentId });
    await client.api.request('/profile', { method: 'PUT', data: { ...preferences, name, role, major: '数学',
      grade: '大二', visible: false, registration: { gender: '其他', enrollmentYear: '2025', phone, wechat } } });
  }
  await captain.api.request('/teams', { method: 'POST', data: { ...preferences, name: '队内交换测试队',
    role: '建模', school: '示例大学', description: '测试同意流程', recruiting: true } });
  const { viewer: lead, myTeam } = await captain.api.request('/state');
  await teammate.api.request('/teams/join', { method: 'POST', data: { code: myTeam.inviteCode, role: '编程' } });
  await third.api.request('/teams/join', { method: 'POST', data: { code: myTeam.inviteCode, role: '论文' } });
  const sender = teammate.page('team');
  const recipient = captain.page('team');
  await sender.onShow();
  assert.equal(sender.data.team.completed, true);
  const memberId = sender.data.viewer.id;
  const contact = (page, peerId) => page.data.team.members.find(({ userId }) => userId === peerId).contactExchange;
  assert.equal(contact(sender, memberId), undefined);

  await sender.exchangeContact(tap({ id: lead.id }));
  assert.deepEqual(teammate.actionSheets.at(-1), ['手机号', '微信号', '手机号和微信号']);
  assert.equal(sender.data.error, '');
  assert.equal(contact(sender, lead.id).pending, 'outgoing');
  await recipient.onShow();
  assert.equal(contact(recipient, memberId).pending, 'incoming');
  assert.equal(contact(recipient, memberId).phone, '');
  assert.equal(contact(recipient, memberId).wechat, '');

  const inbox = captain.page('inbox');
  const accept = async () => {
    await inbox.onShow();
    const pending = inbox.data.entries.find(({ incoming, status }) => incoming && status === 'pending');
    await inbox.resolve(tap({ key: pending.key, action: 'accept' }));
    assert.equal(inbox.data.entries.find(({ key }) => key === pending.key).status, 'accepted');
  };
  await accept();
  await sender.onShow();
  await recipient.onShow();
  assert.equal(contact(sender, lead.id).phone, '00000000303');
  assert.equal(contact(recipient, memberId).phone, '00000000404');
  assert.equal(contact(recipient, memberId).wechat, '');
  assert.equal(contact(recipient, memberId).pending, null);

  await sender.exchangeContact(tap({ id: lead.id }));
  assert.deepEqual(teammate.actionSheets.at(-1), ['微信号', '手机号和微信号']);
  await accept();
  await sender.onShow();
  assert.equal(contact(sender, lead.id).wechat, 'captain_fixture');
  assert.equal(contact(sender, lead.id).modes.length, 0);

  const other = await third.api.request('/state');
  assert.equal(other.connections.length, 0);
  assert.doesNotMatch(JSON.stringify(other), /00000000303|00000000404|captain_fixture|teammate_fixture/);
  const recipientState = await captain.api.request('/state');
  assert.doesNotMatch(JSON.stringify(recipientState.teams), /contactExchange|00000000404|teammate_fixture/);
});

test('native private messages can queue while a send is pending and arrive in order', async (t) => {
  const origin = await localApi(t);
  const posted = Promise.withResolvers();
  const release = Promise.withResolvers();
  t.after(() => release.resolve());
  const sender = miniProgram(origin, async ({ url, method }) => {
    if (method === 'POST' && /^\/api\/messages\/\d+$/.test(new URL(url).pathname)) {
      posted.resolve();
      await release.promise;
    }
  });
  const receiver = miniProgram(origin);
  for (const [client, name, studentId] of [[sender, '测试发信人', '000999006'], [receiver, '测试收信人', '000999007']]) {
    await client.api.signIn('register', { name, studentId });
    await client.api.request('/profile', { method: 'PUT', data: { name, major: '数学', grade: '大二', visible: true,
      role: '建模', track: 'A题', goal: '初次体验', collaboration: '线上协作',
      registration: { gender: '其他', enrollmentYear: '2025', phone: '00000000006' } } });
  }
  const { viewer: recipient } = await receiver.api.request('/state');
  const from = sender.page('messages');
  const to = receiver.page('messages');
  t.after(() => { from.onUnload(); to.onUnload(); });
  from.onLoad({ peer: recipient.id });
  await from.onShow();
  assert.equal(from.data.peer.name, '测试收信人');
  const message = '你好！\n一起看 A 题吗？';
  from.edit(submit('你好！'));
  const sending = from.send(submit(message));
  assert.equal(from.data.draft, '');
  assert.equal(from.data.outgoing[0].body, message);
  from.edit(submit('第二条'));
  await from.send();
  from.edit(submit('第三条'));
  await from.send();
  assert.deepEqual(Array.from(from.data.outgoing, ({ status }) => status), ['sending', 'queued', 'queued']);
  await posted.promise;
  await from.load();
  assert.equal(from.data.outgoing.length, 2);
  assert.equal(from.data.messages.length, 1);
  release.resolve();
  await sending;
  assert.equal(from.data.outgoing.length, 0);
  assert.deepEqual(Array.from(from.data.messages, ({ body }) => body), [message, '第二条', '第三条']);
  assert.equal(from.data.draft, '');
  assert.equal(from.data.messages[0].body, message);
  assert.equal(from.data.messages[0].mine, true);
  assert.equal((await receiver.api.request('/messages/unread')).unreadMessages, 3);

  to.onLoad({});
  await to.onShow();
  assert.equal(to.data.threads[0].unread, 3);
  assert.equal(to.data.threads[0].name, '测试发信人');
  to.onHide();
  to.onLoad({ peer: to.data.threads[0].id });
  await to.onShow();
  assert.equal(to.data.messages[0].body, message);
  assert.deepEqual(Array.from(to.data.messages, ({ body }) => body), [message, '第二条', '第三条']);
  assert.equal(to.data.messages[0].mine, false);
  assert.equal((await receiver.api.request('/messages/unread')).unreadMessages, 0);
});

test('Chances snapshot serves searchable data and eligible three-card packs', async (t) => {
  const origin = await localApi(t);
  const program = miniProgram(origin);
  for (const [kind, expected] of [['events', 144], ['careers', 615]]) {
    const { items, total, filters } = await program.api.request('/opportunities?kind=' + kind);
    assert.equal(total, expected);
    assert.equal(items.length, 12);
    const category = filters.category[0];
    const filtered = await program.api.request('/opportunities?' + program.api.query({ kind, category }));
    assert.ok(filtered.items.length > 0);
    assert.ok(filtered.items.every((item) => item.category === category));
    const detail = await program.api.request('/opportunities/' + encodeURIComponent(items[0].id));
    assert.equal(detail.item.title, items[0].title);
  }
  const source = createOpportunities({ now: () => new Date('2026-12-08T16:01:00Z') });
  for (const kind of ['events', 'careers']) {
    const first = source.draw({ kind });
    const ids = first.items.map((item) => item.id);
    assert.equal(first.day, '2026-12-09');
    assert.equal(new Set(ids).size, 3);
    assert.ok(first.items.every((item) => !['已结束', '报名截止', '仅限受邀', '开放待核对', '资料入口'].includes(item.status)));
    const second = source.draw({ kind, seen: ids.join(',') });
    assert.ok(second.items.every((item) => !ids.includes(item.id)));
  }
});
