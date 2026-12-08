import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { exampleAdvisorsFile } from './advisors.js';
import { createApp } from './index.js';

test('students register immediately and sign in with their name and student ID', async (t) => {
  const { app, store } = createApp({ database: ':memory:', advisorPath: exampleAdvisorsFile });
  const http = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise((done) => http.close(done));
    store.db.close();
  });
  await once(http, 'listening');
  const base = `http://127.0.0.1:${http.address().port}/api`;
  const client = (cookie) => async (path, method = 'GET', body) => {
    const response = await fetch(base + path, {
      method, headers: { ...(cookie && { cookie }), ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const guest = client();
  const first = { name: '同名同学', studentId: '0002026001' };
  const second = { name: '同名同学', studentId: '0002026002' };

  assert.equal((await guest('/auth/code', 'POST', {})).status, 404);
  assert.equal((await guest('/auth/verify', 'POST', {})).status, 404);
  assert.equal((await guest('/auth/register', 'POST', { ...first, studentId: '' })).status, 400);
  const enrolled = await guest('/auth/register', 'POST', first);
  assert.equal(enrolled.status, 201);
  const captain = client(enrolled.cookie);
  const { viewer } = (await captain('/state')).data;
  assert.equal(viewer.username, first.name);
  assert.equal(viewer.profile, null);
  assert.equal(viewer.hasStudentId, true);
  assert.equal(viewer.email, null);
  assert.doesNotMatch(JSON.stringify(viewer), /0002026001|mathsoul\.invalid/);
  assert.equal((await guest('/auth/register', 'POST', { ...first, name: '另一个姓名' })).status, 409);
  const secondResult = await guest('/auth/register', 'POST', second);
  assert.equal(secondResult.status, 201);
  const member = client(secondResult.cookie);
  assert.notEqual((await member('/state')).data.viewer.id, viewer.id);
  assert.equal((await guest('/auth/login', 'POST', { ...first, name: '另一个姓名' })).status, 401);
  assert.equal((await guest('/auth/login', 'POST', first)).status, 200);

  const details = { grade: '大二', major: '数学', track: 'C题', goal: '扎实完赛', collaboration: '线上协作' };
  const captainProfile = { ...details, name: first.name, role: '建模',
    registration: { gender: '男', enrollmentYear: '2025', phone: '00000000001' } };
  assert.equal((await captain('/profile', 'PUT', { ...captainProfile, studentId: second.studentId })).status, 409);
  assert.equal((await captain('/profile', 'PUT', captainProfile)).status, 200);
  const seesCaptain = async () => (await member('/state')).data.people.some(({ id }) => id === viewer.id);
  assert.equal(await seesCaptain(), true);
  assert.equal((await captain('/profile', 'PUT', { ...captainProfile, visible: false })).status, 200);
  assert.equal((await captain('/profile', 'PUT', captainProfile)).status, 200);
  assert.equal(await seesCaptain(), false);
  assert.equal((await member('/profile', 'PUT', { ...details, name: second.name, role: '编程',
    registration: { gender: '女', enrollmentYear: '2025', phone: '00000000002' } })).status, 200);
  const created = await captain('/teams', 'POST', { ...details, name: '集成测试队', school: '示例大学', role: '建模',
    description: '本地集成测试', recruiting: true, advisor: { kind: 'directory', id: 'demo-advisor-modeling' } });
  assert.equal(created.status, 200);
  const { teamId } = created.data;
  assert.equal((await member('/requests', 'POST', { kind: 'application', teamId, role: '编程' })).status, 200);
  const request = (await captain('/state')).data.requests[0];
  assert.equal((await captain(`/requests/${request.id}`, 'POST', { action: 'accept' })).status, 200);
  const team = (await member('/state')).data.myTeam;
  assert.equal(team.id, teamId);
  assert.equal(team.members.length, 2);
  assert.equal(team.advisor.name, '张示例老师');
  assert.deepEqual(team.contacts, []);
  assert.equal((await member('/admin/students')).status, 403);

  const corrected = { name: '更正后的姓名', studentId: '0002026003' };
  assert.equal((await captain('/profile', 'PUT', { ...captainProfile, ...corrected })).status, 200);
  assert.equal((await guest('/auth/login', 'POST', first)).status, 401);
  assert.equal((await guest('/auth/login', 'POST', corrected)).status, 200);
  assert.equal(store.registrationOverview().teams.find(({ id }) => id === teamId).members[0].studentId, corrected.studentId);
});
