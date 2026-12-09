import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { InputError } from './store.js';

const mediaTypes = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.md': 'text/plain',
  '.txt': 'text/plain',
  '.zip': 'application/zip',
};
const allowedKinds = new Set(['paper', 'problem', 'translation', 'analysis', 'results', 'data', 'guide']);
const collectionId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const fileId = /^[a-f0-9]{64}$/;
const visibleText = (value) => typeof value === 'string' && value.length > 0 && value.length <= 320 &&
  !/[\u0000-\u001f\u007f]/.test(value);
const validSize = (value) => Number.isSafeInteger(value) && value > 0;
const safeName = (name) => name.replace(/[\\/:*?"<>|]/g, ' ').trim();

export function createLearningLibrary(directory) {
  const root = resolve(directory);
  let installed;

  function load() {
    if (installed) return installed;
    let raw;
    try {
      raw = readFileSync(join(root, 'catalog.json'), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return { files: [], collections: [], documents: new Map(), bundles: new Map() };
      throw error;
    }
    const { files, collections } = JSON.parse(raw);
    if (!Array.isArray(files) || !Array.isArray(collections)) throw new Error('Invalid learning library catalog.');
    const documents = new Map();
    const bundles = new Map();

    for (const item of collections) {
      const { id, title, description, filename, bytes, entries } = item;
      if (!collectionId.test(id) || bundles.has(id) || !visibleText(title) || !visibleText(description) ||
          !visibleText(filename) || !validSize(bytes) || !validSize(entries)) throw new Error('Invalid learning collection.');
      bundles.set(id, { path: join('archives', id + '.zip'), name: safeName(filename), ext: '.zip' });
    }

    const summaries = files.map(({ id, title, name, bytes, kind, ext, year, problem, detail, collections: sources }) => {
      if (!fileId.test(id) || documents.has(id) || !Object.hasOwn(mediaTypes, ext) || ext === '.zip' ||
          !visibleText(title) || !visibleText(name) || !validSize(bytes) || !allowedKinds.has(kind) ||
          (year != null && (!Number.isInteger(year) || year < 1900 || year > 2099)) ||
          (problem && !/^[A-F]$/.test(problem)) ||
          !Array.isArray(sources) || !sources.length || !sources.every((id) => bundles.has(id))) {
        throw new Error('Invalid learning document.');
      }
      documents.set(id, { path: join('files', id + ext), name: safeName(title) + ext, ext });
      return { id, title, name, bytes, kind, ext, year, problem, detail: visibleText(detail) ? detail : '', collections: sources };
    });

    installed = {
      files: summaries,
      collections: collections.map(({ id, title, description, filename, bytes, entries }) => ({
        id, title, description, filename, bytes, entries,
      })),
      documents, bundles,
    };
    return installed;
  }

  return {
    catalog() {
      const { files, collections } = load();
      return { files, collections };
    },
    send(req, res, next, collection = false) {
      const index = collection ? load().bundles : load().documents;
      const file = index.get(req.params.id);
      if (!file) throw new InputError('这份学习资料不存在。', 404);
      const disposition = file.ext === '.pdf' && req.query.download !== '1' ? 'inline' : 'attachment';
      const encoded = encodeURIComponent(file.name).replace(/['()*]/g,
        (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase());
      res.type(mediaTypes[file.ext]).set('Content-Disposition',
        `${disposition}; filename="material${file.ext}"; filename*=UTF-8''${encoded}`);
      res.sendFile(file.path, { root, dotfiles: 'deny', cacheControl: false }, (error) => {
        if (error) next(error.status === 404 ? new InputError('这份学习资料暂时无法读取。', 404) : error);
      });
    },
  };
}
