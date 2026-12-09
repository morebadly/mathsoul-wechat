import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from './index.js';

test('learning materials require login and serve PDF ranges and ZIP attachments', async (t) => {
  const libraryPath = await mkdtemp(join(tmpdir(), 'mathsoul-library-'));
  const documentId = 'a'.repeat(64);
  const collectionId = 'sample-materials';
  const pdf = Buffer.from('%PDF-1.5\n%%EOF\n');
  const zip = Buffer.alloc(22);
  zip.write('PK\u0005\u0006');
  await Promise.all(['files', 'archives'].map((directory) => mkdir(join(libraryPath, directory))));
  await Promise.all([
    writeFile(join(libraryPath, 'files', documentId + '.pdf'), pdf),
    writeFile(join(libraryPath, 'archives', collectionId + '.zip'), zip),
    writeFile(join(libraryPath, 'catalog.json'), JSON.stringify({
      collections: [{ id: collectionId, title: '样例资料包', description: '测试资料', filename: '样例资料包.zip',
        bytes: zip.length, entries: 1 }],
      files: [{ id: documentId, title: '2026 A 题 · 样例赛题', name: 'sample.pdf', kind: 'problem',
        year: 2026, problem: 'A', bytes: pdf.length, ext: '.pdf', collections: [collectionId], archive: collectionId, index: 0 }],
    })),
  ]);

  const { app, store } = createApp({ database: ':memory:', libraryPath });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise((done) => server.close(done));
    store.db.close();
    await rm(libraryPath, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const catalog = '/api/library';
  const file = catalog + '/files/' + documentId;
  const bundle = catalog + '/collections/' + collectionId;
  for (const path of [catalog, file, bundle]) {
    assert.equal((await fetch(origin + path)).status, 401);
  }

  const account = { name: '学习资料测试用户', studentId: '0002026066' };
  const signed = await fetch(origin + '/api/auth/register', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(account) });
  assert.equal(signed.status, 201);
  const cookie = signed.headers.get('set-cookie').split(';')[0];
  const read = (path, headers) => fetch(origin + path, { headers: { cookie, ...headers } });
  const contents = await (await read(catalog)).json();
  assert.equal(contents.files[0].title, '2026 A 题 · 样例赛题');
  assert.equal(contents.collections[0].entries, 1);
  assert.equal(contents.files[0].archive, undefined);
  assert.equal(contents.files[0].index, undefined);

  const preview = await read(file, { Range: 'bytes=0-4' });
  assert.equal(preview.status, 206);
  assert.equal(preview.headers.get('content-range'), 'bytes 0-4/' + pdf.length);
  assert.match(preview.headers.get('content-disposition'), /^inline;.*filename\*=/);
  assert.equal(preview.headers.get('cache-control'), 'no-store');
  assert.equal(await preview.text(), '%PDF-');
  assert.match((await read(file + '?download=1')).headers.get('content-disposition'), /^attachment;/);
  const download = await read(bundle);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'application/zip');
  assert.match(download.headers.get('content-disposition'), /^attachment;.*filename\*=/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), zip);
  assert.equal((await read(catalog + '/files/' + 'b'.repeat(64))).status, 404);
});
