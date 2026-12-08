import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Button, Empty, SelectBox } from './ui.jsx';
import { useLanguage } from './i18n.jsx';

const fields = { category: '类型', region: '地区', city: '城市', field: '领域', format: '形式', status: '状态' };
const today = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
const favoritesKey = 'mathsoul:chances-bookmarks';
const drawsKey = 'mathsoul:chances-draws';

function readStorage(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function writeStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}
function draws() {
  const record = readStorage(drawsKey, {});
  return record.day === today() ? record : { day: today(), count: 0, events: [], careers: [] };
}

function OpportunityCard({ item, saved, toggle }) {
  const { t } = useLanguage();
  return <article className="roster-card recruiting-card">
    <div className="row"><span className="role-stamp">{t(item.category)}</span>
      <span className="pill">{t(item.status)}</span></div>
    <h2>{item.title}</h2>
    <p className="roster-meta">{[item.organization,item.region,item.city,item.field].filter(Boolean).join(' · ')}</p>
    <p className="long-text">{item.summary}</p>
    {(item.deadline || item.deadlineLabel) && <p className="muted small">{t('截止日期')} · {item.deadline || item.deadlineLabel}</p>}
    {item.sourceName && <p className="muted small">{t('来源')} · {item.sourceName}</p>}
    <div className="row match-actions">
      <a className="btn sm" href={item.url} rel="noopener noreferrer" target="_blank">{t('查看原公告')}</a>
      <Button variant="outline" className="sm" aria-pressed={saved} onClick={() => toggle(item)}>
        {t(saved ? '取消收藏' : '收藏机会')}
      </Button>
    </div>
  </article>;
}

export function Opportunities() {
  const { t, feedback } = useLanguage();
  const [view, setView] = useState('events');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(() => readStorage(favoritesKey, []));
  const [cards, setCards] = useState([]);
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(() => 10 - draws().count);

  useEffect(() => {
    if (view === 'saved') return;
    let active = true;
    api('/opportunities?' + new URLSearchParams({ kind: view, page, q: query, ...filters }))
      .then((result) => { if (active) setCatalog(result); })
      .catch((failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [view, page, query, filters]);

  function changeView(value) {
    setView(value); setPage(1); setFilters({}); setCatalog(null); setCards([]); setError('');
  }
  function toggle(item) {
    const next = saved.some(({ id }) => id === item.id) ? saved.filter(({ id }) => id !== item.id) : [item, ...saved];
    setSaved(next);
    writeStorage(favoritesKey, next);
  }
  async function draw() {
    const record = draws();
    if (record.count >= 10) { setRemaining(0); return; }
    setBusy(true);
    setError('');
    const kind = view;
    try {
      const result = await api('/opportunities/draw?' + new URLSearchParams({ kind, seen: record[kind].join(',') }));
      const updated = result.day === record.day ? record : { day: result.day, count: 0, events: [], careers: [] };
      updated.count++;
      updated[kind] = [...new Set([...updated[kind], ...result.items.map(({ id }) => id)])];
      writeStorage(drawsKey, updated);
      setRemaining(10 - updated.count);
      setCards(result.items.map((item) => ({ item, flipped: false })));
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  const visible = view === 'saved' ? saved : catalog?.items;
  const card = (item, key = item.id) => <OpportunityCard key={key} {...{ item, toggle }} saved={saved.some(({ id }) => id === item.id)} />;

  return <>
    <div className="row match-actions">
      {[['events','活动赛事'], ['careers','实习与职业'], ['saved','我的收藏']].map(([value,label]) =>
        <Button key={value} variant={value === view ? 'primary' : 'outline'} disabled={busy}
          aria-pressed={value === view} onClick={() => changeView(value)}>{t(label)}</Button>)}
    </div>
    {view !== 'saved' && <>
      <div className="toolbar match-toolbar">
        <input type="search" aria-label={t('搜索机会')} placeholder={t('搜索机会')} value={query}
          onChange={(event) => { setQuery(event.target.value); setPage(1); setError(''); }}/>
        {Object.entries(catalog?.filters ?? {}).filter(([,values]) => values.length).map(([field,values]) =>
          <SelectBox key={field} aria-label={t(fields[field])} value={filters[field] ?? ''}
            onChange={(event) => { setFilters({ ...filters, [field]: event.target.value }); setPage(1); setError(''); }}>
            <option value="">{t(fields[field])}</option>
            {values.map((value) => <option key={value} value={value}>{t(value)}</option>)}
          </SelectBox>)}
      </div>
      <div className="row match-actions"><Button onClick={draw} disabled={busy || remaining <= 0}>{t('抽取三条机会')}</Button>
        <span className="muted small">{t('今日剩余 {count} 次', { count: remaining })}</span></div>
      {cards.length > 0 && <div className="roster-list">{cards.map(({ item, flipped }, index) =>
        flipped ? card(item) : <Button key={item.id} variant="outline" onClick={() =>
          setCards(cards.map((entry) => entry.item.id === item.id ? { ...entry, flipped: true } : entry))}>
          {t('翻开第 {index} 张机会卡', { index: index + 1 })}
        </Button>)}</div>}
    </>}
    {error && <p role="alert" className="form-error">{feedback(error)}</p>}
    {visible?.length ? <div className="roster-list">{visible.map((item) => card(item))}</div>
      : visible ? <Empty title={t('暂无机会')}/> : !error && <p role="status">{t('正在加载机会…')}</p>}
    {view !== 'saved' && catalog?.pages > 1 && <div className="row pager">
      <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('上一页')}</Button>
      <span>{catalog.page} / {catalog.pages}</span>
      <Button variant="outline" disabled={page >= catalog.pages} onClick={() => setPage(page + 1)}>{t('下一页')}</Button>
    </div>}
  </>;
}
