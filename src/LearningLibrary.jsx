import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Download, ExternalLink, FileText, FolderArchive } from 'lucide-react';
import { api } from './api.js';
import { useLanguage } from './i18n.jsx';
import { groupLibraryFiles, libraryKinds, librarySections } from './learning-library-catalog.js';
import { Button, Empty, Field, SelectBox } from './ui.jsx';
import './learning-library.css';

const noFiles = [];
const perPage = 12;
const normalized = (value) => String(value ?? '').normalize('NFKC').toLowerCase();
const sizeLabel = (bytes) => bytes >= 1_000_000
  ? (bytes / 1_000_000).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1000)) + ' KB';

function LibraryGroup({ group, sources, t }) {
  const title = group.title || (group.isProblem ? t('赛题与附件') : t('队伍 {team}', { team: group.team }));
  const context = [group.title && group.team && t('队伍 {team}', { team: group.team }), group.school].filter(Boolean);
  return <li className="card library-group">
    <header className="library-group-heading">
      <div>
        <h3>{title}</h3>
        {context.length > 0 && <p className="small muted">{context.join(' · ')}</p>}
      </div>
      {group.bilingual && <span className="pill library-bilingual">{t('中英双版')}</span>}
    </header>
    <ul className="library-versions">
      {group.files.map((file) => {
        const link = `/api/library/files/${file.id}`;
        const label = t(file.label) + (group.isProblem && file.kind === 'data' ? ` · ${file.name}` : '');
        const source = file.collections.map((id) => sources.get(id)).filter(Boolean).join(' / ');
        const accessibleTitle = `${title} · ${label}${source ? ` · ${source}` : ''}`;
        return <li className="library-version" key={file.id}>
          <div className="library-version-info">
            <strong>{label}</strong>
            <span className="small muted">{[file.ext.slice(1).toUpperCase(), sizeLabel(file.bytes), source].filter(Boolean).join(' · ')}</span>
          </div>
          <div className="library-actions">
            {file.ext === '.pdf' && <a href={link} target="_blank" rel="noopener" className="btn sm ghost"
              aria-label={t('在线打开 {title}', { title: accessibleTitle })}>
              <ExternalLink size={15} aria-hidden="true" />{t('在线打开')}
            </a>}
            <a href={link + '?download=1'} className="btn sm" download
              aria-label={t('下载 {title}', { title: accessibleTitle })}>
              <Download size={15} aria-hidden="true" />{t('下载')}
            </a>
          </div>
        </li>;
      })}
    </ul>
  </li>;
}

export function LearningLibrary({ viewer, onLogin }) {
  const { t, feedback } = useLanguage();
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState('files');
  const [filters, setFilters] = useState({ query: '', year: '', kind: '', problem: '', collection: '', bilingual: false });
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

  const files = catalog?.files ?? noFiles;
  const groups = useMemo(() => groupLibraryFiles(files), [files]);
  const collections = catalog?.collections ?? [];
  const sources = new Map(collections.map((collection) => [collection.id, t(collection.title)]));
  const years = [...new Set(files.map(({ year }) => year).filter(Boolean))].sort((a, b) => b - a);
  const problems = [...new Set(files.map(({ problem }) => problem).filter(Boolean))].sort();
  const words = normalized(filters.query).trim().split(/\s+/).filter(Boolean);
  const matches = groups.filter((group) => {
    if ((filters.year && group.year !== Number(filters.year)) || (filters.problem && group.problem !== filters.problem) ||
        (filters.bilingual && !group.bilingual) || !group.files.some((file) =>
          (!filters.kind || file.kind === filters.kind) && (!filters.collection || file.collections.includes(filters.collection)))) return false;
    if (!words.length) return true;
    const searchable = normalized([group.title, group.team, group.school, group.year, group.problem,
      ...group.files.flatMap((file) => [file.title, file.name, file.detail, file.label, t(file.label),
        libraryKinds[file.kind], t(libraryKinds[file.kind]), ...file.collections.map((id) => sources.get(id))])].join(' '));
    return words.every((word) => searchable.includes(word));
  });
  const pages = Math.max(1, Math.ceil(matches.length / perPage));
  const current = Math.min(page, pages);
  const sections = librarySections(matches.slice((current - 1) * perPage, current * perPage));
  const choices = [
    ['year', '年份', '全部年份', years.map((year) => [year, year])],
    ['problem', '题号', '全部题号', problems.map((problem) => [problem, t('{letter} 题', { letter: problem })])],
    ['kind', '资料类型', '全部类型', Object.entries(libraryKinds).map(([key, title]) => [key, t(title)])],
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
            onClick={() => setView('files')}><FileText size={17} aria-hidden="true" />{t('按年份和题号浏览')}</Button>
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
            <label className="library-pair-filter">
              <input type="checkbox" checked={filters.bilingual}
                onChange={(event) => update('bilingual', event.target.checked)} />{t('只看中英双版')}
            </label>
          </div>
          <div className="library-results" ref={results}>
            <p className="muted small" role="status">{t('共 {groups} 组 · {count} 个文件', {
              groups: matches.length, count: matches.reduce((total, group) => total + group.files.length, 0),
            })}</p>
            {sections.length ? sections.map(({ year, problem, groups: topicGroups }) =>
              <section className="library-topic" key={`${year || ''}-${problem || ''}`}>
                <h2>{year ? [year, problem && t('{letter} 题', { letter: problem })].filter(Boolean).join(' · ')
                  : t('其他资料')}</h2>
                <ul className="library-list">
                  {topicGroups.map((group) => <LibraryGroup key={group.key} group={group} sources={sources} t={t} />)}
                </ul>
              </section>) : <Empty title={t('没有找到符合条件的学习资料')} />}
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
