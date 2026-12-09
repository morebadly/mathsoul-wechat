import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Download, ExternalLink, FileText, FolderArchive } from 'lucide-react';
import { api } from './api.js';
import { useLanguage } from './i18n.jsx';
import { Button, Empty, Field, SelectBox } from './ui.jsx';
import './learning-library.css';

const kinds = {
  problem: '历年赛题', paper: '论文原文', translation: '中文译稿', analysis: '模型与写作分析',
  results: '比赛成绩', data: '赛题数据', guide: '目录与说明',
};
const perPage = 16;
const normalized = (value) => String(value ?? '').normalize('NFKC').toLowerCase();
const sizeLabel = (bytes) => bytes >= 1_000_000
  ? (bytes / 1_000_000).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1000)) + ' KB';

export function LearningLibrary({ viewer, onLogin }) {
  const { t, feedback } = useLanguage();
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState('files');
  const [filters, setFilters] = useState({ query: '', year: '', kind: '', problem: '', collection: '' });
  const [page, setPage] = useState(1);
  const results = useRef(null);
  const viewerId = viewer?.id;

  useEffect(() => {
    if (!viewerId) return undefined;
    let active = true;
    api('/library').then((result) => {
      if (active) setCatalog(result);
    }).catch((failure) => {
      if (active) setError(failure.message);
    });
    return () => { active = false; };
  }, [viewerId, attempt]);

  function update(name, value) {
    setFilters((current) => ({ ...current, [name]: value }));
    setPage(1);
  }

  function turn(next) {
    setPage(next);
    results.current?.scrollIntoView({ block: 'start' });
  }

  const files = catalog?.files ?? [];
  const collections = catalog?.collections ?? [];
  const sources = new Map(collections.map((collection) => [collection.id, t(collection.title)]));
  const years = [...new Set(files.map(({ year }) => year).filter(Boolean))].sort((a, b) => b - a);
  const problems = [...new Set(files.map(({ problem }) => problem).filter(Boolean))].sort();
  const words = normalized(filters.query).trim().split(/\s+/).filter(Boolean);
  const matches = files.filter((item) => {
    if ((filters.year && item.year !== Number(filters.year)) || (filters.kind && item.kind !== filters.kind) ||
        (filters.problem && item.problem !== filters.problem) ||
        (filters.collection && !item.collections.includes(filters.collection))) return false;
    if (!words.length) return true;
    const searchable = normalized([item.title, item.name, item.detail, item.year, item.problem,
      kinds[item.kind], t(kinds[item.kind]), ...item.collections.map((id) => sources.get(id))].join(' '));
    return words.every((word) => searchable.includes(word));
  });
  const pages = Math.max(1, Math.ceil(matches.length / perPage));
  const current = Math.min(page, pages);
  const choices = [
    ['year', '年份', '全部年份', years.map((year) => [year, year])],
    ['problem', '题号', '全部题号', problems.map((problem) => [problem, t('{letter} 题', { letter: problem })])],
    ['kind', '资料类型', '全部类型', Object.entries(kinds).map(([key, title]) => [key, t(title)])],
    ['collection', '资料来源', '全部来源', [...sources]],
  ];

  return <section className="library-page">
    <header className="page-mast"><div><h1>{t('学习资料中心')}</h1>
      <p>{t('查找历年美赛赛题、论文、中文译稿和模型写作分析。')}</p></div><BookOpen size={42} aria-hidden="true" /></header>
    {!viewer ? <Empty title={t('登录后可以查看和下载学习资料')}
      action={<Button onClick={onLogin}>{t('登录')}</Button>} /> :
      error ? <Empty title={feedback(error)} action={<Button onClick={() => {
        setError('');
        setAttempt((previous) => previous + 1);
      }}>{t('重试')}</Button>} /> :
      !catalog ? <p className="loading" role="status">{t('正在加载学习资料…')}</p> :
      !collections.length ? <Empty title={t('学习资料暂未上架')} /> : <>
        <nav className="library-tabs" aria-label={t('资料浏览方式')}>
          <Button variant={view === 'files' ? 'primary' : 'outline'} aria-pressed={view === 'files'}
            onClick={() => setView('files')}><FileText size={17} aria-hidden="true" />{t('单份资料')}</Button>
          <Button variant={view === 'bundles' ? 'primary' : 'outline'} aria-pressed={view === 'bundles'}
            onClick={() => setView('bundles')}><FolderArchive size={17} aria-hidden="true" />{t('整套下载')}</Button>
        </nav>
        {view === 'bundles' ? <ul className="library-list">
          {collections.map((item) => <li className="card library-entry" key={item.id}>
            <FolderArchive size={24} aria-hidden="true" className="library-file-icon" />
            <div className="library-entry-text">
              <h2>{t(item.title)}</h2>
              <p>{t(item.description)}</p>
              <p className="small muted">{t('{count} 个文件', { count: item.entries })} · ZIP · {sizeLabel(item.bytes)}</p>
            </div>
            <div className="library-actions">
              <a className="btn sm" href={`/api/library/collections/${item.id}`} download>
                <Download size={16} aria-hidden="true" />{t('下载资料包')}
              </a>
            </div>
          </li>)}
        </ul> : <>
          <div className="card library-filters">
            <div className="library-search"><Field label={t('搜索资料')}>
              <input type="search" value={filters.query} onChange={(event) => update('query', event.target.value)}
                placeholder={t('搜索题目、关键词或队伍编号')} />
            </Field></div>
            {choices.map(([name, label, all, options]) => <Field key={name} label={t(label)}>
              <SelectBox value={filters[name]} onChange={(event) => update(name, event.target.value)}>
                <option value="">{t(all)}</option>
                {options.map(([key, text]) => <option value={key} key={key}>{text}</option>)}
              </SelectBox>
            </Field>)}
          </div>
          <div className="library-results" ref={results}>
            <p className="muted small" role="status">{t('共 {count} 份资料', { count: matches.length })}</p>
            {matches.length ? <ul className="library-list">
              {matches.slice((current - 1) * perPage, current * perPage).map((item) => {
                const link = `/api/library/files/${item.id}`;
                return <li className="card library-entry" key={item.id}>
                  <FileText size={24} aria-hidden="true" className="library-file-icon" />
                  <div className="library-entry-text">
                    <div className="row library-entry-type">
                      <span className="pill">{t(kinds[item.kind])}</span>
                      <span className="small muted">{[item.year, item.problem && t('{letter} 题', { letter: item.problem }),
                        item.ext.slice(1).toUpperCase(), sizeLabel(item.bytes)].filter(Boolean).join(' · ')}</span>
                    </div>
                    <h2>{item.title}</h2>
                    {item.detail && <p>{item.detail}</p>}
                    <p className="small muted">{item.collections.map((id) => sources.get(id)).filter(Boolean).join(' / ')}</p>
                  </div>
                  <div className="library-actions">
                    {item.ext === '.pdf' && <a href={link} target="_blank" rel="noopener" className="btn sm ghost"
                      aria-label={t('在线打开 {title}', { title: item.title })}>
                      <ExternalLink size={15} aria-hidden="true" />{t('在线打开')}
                    </a>}
                    <a href={link + '?download=1'} className="btn sm" download
                      aria-label={t('下载 {title}', { title: item.title })}>
                      <Download size={15} aria-hidden="true" />{t('下载')}
                    </a>
                  </div>
                </li>;
              })}
            </ul> : <Empty title={t('没有找到符合条件的学习资料')} />}
            {pages > 1 && <nav className="row library-pager" aria-label={t('学习资料分页')}>
              <Button className="sm" variant="outline" disabled={current === 1} onClick={() => turn(current - 1)}>
                <ArrowLeft size={15} aria-hidden="true" />{t('上一页')}
              </Button>
              <span className="small">{t('第 {page} / {pages} 页', { page: current, pages })}</span>
              <Button className="sm" variant="outline" disabled={current === pages} onClick={() => turn(current + 1)}>
                {t('下一页')}<ArrowRight size={15} aria-hidden="true" />
              </Button>
            </nav>}
          </div>
        </>}
      </>}
  </section>;
}
