import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { InputError } from './store.js';

const catalogFiles = {
  events: ['events', 'imported-events'],
  careers: ['careers', 'imported-careers-a', 'imported-careers-b'],
};
const source = new URL('../integrations/chances/dist/data/', import.meta.url);
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short' });
const text = (value) => typeof value === 'string' ? value.trim() : '';
const key = (value) => text(value).normalize('NFKC').toLowerCase();
const list = (value) => Array.isArray(value) ? value.map(text).filter(Boolean) : [];
const closed = new Set(['已结束', '报名截止', '仅限受邀', '开放待核对', '资料入口']);
const pageSize = 12;

export function opportunityStatus(resource, today) {
  if ((resource.end && resource.end < today) ||
      (!resource.end && !resource.start && resource.deadline && resource.deadline < today)) return '已结束';
  if (resource.verification.includes('尚未逐条核对')) {
    return resource.type === 'portal' ? '资料入口' : '开放待核对';
  }
  if (resource.type === 'portal') return '长期入口';
  if (resource.access.includes('受邀')) return '仅限受邀';
  if (resource.start && resource.start <= today) return '进行中';
  if (resource.deadline) return resource.deadline >= today ? '报名中' : '报名截止';
  return resource.start ? '即将开始' : '查看官网';
}

function asOpportunity(record, kind) {
  const title = text(record?.title);
  const id = text(record?.id);
  if (!title || !id) return null;
  let url;
  try { url = new URL(text(record.url)); }
  catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  return {
    id, kind, title, url: url.href,
    ...Object.fromEntries(['organization','category','field','region','city','format','summary','sourceName',
      'provenance','type','start','end','deadline','deadlineLabel','verification','access'].map((name) => [name, text(record[name])])),
    tags: list(record.tags),
    cities: list(record.cities),
  };
}

export function createOpportunities({ sourceDir = source, now = () => new Date() } = {}) {
  const catalogs = new Map();

  function catalog(kind) {
    if (!Object.hasOwn(catalogFiles, kind)) throw new InputError('请选择活动或职业机会。');
    if (catalogs.has(kind)) return catalogs.get(kind);
    const ids = new Set();
    const identities = new Set();
    const entries = [];
    for (const file of catalogFiles[kind]) {
      let rows;
      try { rows = JSON.parse(readFileSync(new URL(`${file}.json`, sourceDir), 'utf8')); }
      catch (error) {
        if (error.code === 'ENOENT') throw new InputError('机会目录尚未初始化。', 503);
        throw error;
      }
      for (const row of rows) {
        const item = asOpportunity(row, kind);
        if (!item) continue;
        const name = key(item.title).replace(/[\p{P}\p{Z}]/gu, '');
        const identity = kind === 'events' && (item.start || item.end) ? `${name}:${item.start}:${item.end}`
          : `${name}:${key(item.url.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, ''))}`;
        if (ids.has(item.id) || identities.has(identity)) continue;
        identities.add(identity);
        ids.add(item.id);
        entries.push(item);
      }
    }
    catalogs.set(kind, entries);
    return entries;
  }

  function withStatus(item, today) {
    return { ...item, status: opportunityStatus(item, today) };
  }

  return {
    list(query) {
      const kind = query.kind ?? 'events';
      const today = dateFormat.format(now());
      const base = catalog(kind).map((item) => withStatus(item, today));
      const words = key(query.q).slice(0, 120).split(/\s+/).filter(Boolean);
      const fields = ['category', 'region', 'city', 'field', 'format', 'status'];
      const matches = base.filter((item) => {
        const haystack = key([item.title,item.organization,item.summary,item.region,item.city,item.field,...item.cities,...item.tags].join(' '));
        return words.every((word) => haystack.includes(word)) && fields.every((name) =>
          !query[name] || item[name] === query[name] || (name === 'city' && item.cities.includes(query.city)));
      });
      const requestedPage = Number(query.page);
      const pages = Math.ceil(matches.length / pageSize);
      const page = Number.isSafeInteger(requestedPage) ? Math.min(Math.max(requestedPage, 1), pages || 1) : 1;
      const offset = (page - 1) * pageSize;
      return {
        items: matches.slice(offset, offset + pageSize), page, pages, total: matches.length,
        filters: Object.fromEntries(fields.map((name) => [name, [...new Set(base.flatMap((item) =>
          name === 'city' ? [item.city, ...item.cities] : [item[name]]).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'zh-CN'))])),
      };
    },
    detail(id) {
      const item = Object.keys(catalogFiles).map(catalog).flat().find((entry) => entry.id === id);
      if (!item) throw new InputError('这条机会已不存在。', 404);
      return { item: withStatus(item, dateFormat.format(now())) };
    },
    draw(query) {
      const today = dateFormat.format(now());
      const seen = new Set(text(query.seen).slice(0, 3000).split(','));
      const eligible = catalog(query.kind ?? 'events').map((item) => withStatus(item, today)).filter((item) =>
        !closed.has(item.status) && (!item.deadline || item.deadline >= today));
      if (eligible.length < 3) throw new InputError('当前可抽取的机会不足三条。', 409);
      const fresh = eligible.filter((item) => !seen.has(item.id));
      const pool = fresh.length >= 3 ? fresh : eligible;
      const items = Array.from({ length: 3 }, () => pool.splice(randomInt(pool.length), 1)[0]);
      return { items, day: today };
    },
  };
}
