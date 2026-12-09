import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, BriefcaseBusiness, GraduationCap, UserRound, UsersRound } from 'lucide-react';
import { goalLabels, goals, roles, trackIncludes, trackLabels, tracks } from '../shared/options.js';
import { AdvisorsPage } from './AdvisorsPage.jsx';
import { Opportunities } from './Opportunities.jsx';
import { Button, Empty, SelectBox } from './ui.jsx';
import { Sprite } from './pack/TeammateCard.jsx';
import cardStyles from './pack/cardStyles.json';
import { useLanguage } from './i18n.jsx';

function rating(entry, preferred, roleFit) {
  if (!preferred) return { score: 0, reasons: [] };
  const reasons = [];
  let score = 0;
  if (roleFit) { score += 5; reasons.push('分工互补'); }
  if (entry.goal && entry.goal === preferred.goal) { score += 3; reasons.push('参赛目标一致'); }
  if (entry.collaboration && entry.collaboration === preferred.collaboration) {
    score += 2;
    reasons.push('协作方式一致');
  }
  if (entry.track !== '均可' && entry.track === preferred.track) {
    score += 2;
    reasons.push('赛题方向一致');
  } else if (entry.track !== '均可' &&
    (trackIncludes(entry.track, preferred.track) || trackIncludes(preferred.track, entry.track))) {
    score += 1;
    reasons.push('赛题范围相符');
  }
  return { score, reasons };
}

const sections = {
  directory: { label: '找队友', href: '#/lobby', icon: UserRound, intro: '浏览正在寻找队友的同学。' },
  recruiting: { label: '找队伍', href: '#/lobby/teams', icon: UsersRound, intro: '按组队状态和空缺分工查看队伍。' },
  advisors: { label: '找导师', href: '#/lobby/advisors', icon: GraduationCap, intro: '按研究方向寻找指导老师，为队伍选择一位导师。' },
  opportunities: { label: '机会喵', href: '#/lobby/opportunities', icon: BriefcaseBusiness, intro: '浏览活动赛事和职业机会，或抽取三张机会卡。' },
};

const teammatesPerPage = 6;

function SoloDirectory({ state, launch, show }) {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [goal, setGoal] = useState('');
  const [track, setTrack] = useState('');
  const [page, setPage] = useState(0);
  const results = useRef(null);
  const { viewer, myTeam } = state;
  const needle = query.trim().toLowerCase();
  const candidates = state.people.filter(person => {
    const text = [person.name, person.school, person.major, person.grade, person.track, person.skills, person.collaboration, person.bio].join(' ').toLowerCase();
    return text.includes(needle) && (!role || person.role === role) && (!goal || person.goal === goal)
      && (!track || trackIncludes(track, person.track));
  }).map(person => ({ person, ...rating(person, myTeam ?? viewer?.profile,
    myTeam ? myTeam.openings.includes(person.role) : viewer?.profile?.role !== person.role) }))
    .sort((a,b) => b.score - a.score || b.person.id - a.person.id);
  const pageCount = Math.ceil(candidates.length / teammatesPerPage);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const first = currentPage * teammatesPerPage;
  const matches = candidates.slice(first, first + teammatesPerPage);
  function goToPage(nextPage) {
    setPage(nextPage);
    results.current?.scrollIntoView({ block: 'start' });
  }
  const filters = [
    ['分工', role, setRole, roles], ['赛题', track, setTrack, tracks, trackLabels],
    ['参赛目标', goal, setGoal, goals, goalLabels],
  ];
  return <>
    <div className="toolbar match-toolbar lobby-filters">
      <input type="search" aria-label={t("搜索队友")} placeholder={t("搜索姓名、专业或技能")} value={query}
        onChange={event => { setQuery(event.target.value); setPage(0); }}/>
      {filters.map(([label, value, setValue, options, labels]) => <SelectBox key={label}
        aria-label={t('筛选{field}', { field: t(label) })} value={value}
        onChange={event => { setValue(event.target.value); setPage(0); }}>
        <option value="">{t('全部' + label)}</option>{options.map(item => <option key={item} value={item}>{t(labels?.[item] ?? item)}</option>)}
      </SelectBox>)}
    </div>
    {matches.length ? <>
      <div className="roster-list teammate-list" ref={results}>
        {matches.map((match) => <SoloCard key={match.person.id} {...match} {...{ state, launch, show }}/>)}
      </div>
      {pageCount > 1 && <nav className="row pager match-pager" aria-label={t('队友分页')}>
        <Button variant="outline" className="sm" disabled={currentPage === 0}
          onClick={() => goToPage(currentPage - 1)}><ArrowLeft size={15}/>{t('上一页')}</Button>
        <span className="mono small" aria-live="polite">
          {t('第 {page} / {pages} 页 · 共 {total} 位', { page: currentPage + 1, pages: pageCount, total: candidates.length })}
        </span>
        <Button variant="outline" className="sm" disabled={currentPage === pageCount - 1}
          onClick={() => goToPage(currentPage + 1)}>{t('下一页')}<ArrowRight size={15}/></Button>
      </nav>}
    </> : <Empty title={t("暂时没有符合条件的队友")}/>}
  </>;
}

function SoloCard({ person, reasons, state, show, launch }) {
  const { t } = useLanguage();
  const { myTeam, viewer } = state;
  const skin = cardStyles[(person.id * 5 + 4) % cardStyles.length];
  const invite = myTeam && myTeam.captainId === viewer?.id && myTeam.recruiting && myTeam.openings.length > 0;
  const pending = state.requests.some(r => r.status === 'pending' && r.teamId === myTeam?.id && r.userId === person.id);
  const connected = state.connections?.some(r => ['pending','accepted'].includes(r.status) && (r.senderId === person.id || r.recipientId === person.id));
  return <article className="roster-card solo-card">
    <div className="solo-portrait" style={{ background: skin.windowBg }}><Sprite character={skin.character}/></div>
    <div className="solo-info">
      <span className="role-stamp">{t(person.role)}</span><h2>{person.name}</h2>
      <p className="roster-meta">{[t(person.school), person.grade, person.major].filter(Boolean).join(' · ')}</p>
      <p className="small">{[person.track, person.goal, person.collaboration].filter(Boolean).map((value) => t(value)).join(' · ')}</p>
      {person.skills && <div className="tags">{person.skills.split(/[、,，]/).filter(Boolean).map((s,i) => <span key={i}>{s.trim()}</span>)}</div>}
      {person.bio && <p className="solo-bio">{person.bio}</p>}
      {reasons.length > 0 && <p className="why">{reasons.map((reason) => t(reason)).join(' · ')}</p>}
      <div className="row match-actions">
        <Button variant="outline" className="sm" onClick={() => show({kind:'person', id:person.id})}>{t("查看名片")}<ArrowUpRight size={14}/></Button>
        <Button variant="outline" className="sm" data-message-peer={person.id}
          onClick={() => launch({ kind: 'message', id: person.id })}>{t('发私信')}</Button>
        {!pending && (invite || !connected) && <Button className="sm" onClick={() => launch({ kind:invite?'invite':'connect', id:person.id })}>
          {invite ? t("邀请加入") : t("申请交换联系方式")}</Button>}
      </div>
    </div>
  </article>;
}

function RecruitingTeams({ teams, show }) {
  const { t, language } = useLanguage();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const needle = query.trim().toLowerCase();
  const matches = teams.filter((team) => team.name.toLowerCase().includes(needle)
    && (!status || (status === 'completed' ? team.completed : !team.completed && team.recruiting))
    && (!role || (!team.completed && team.recruiting && team.openings.includes(role))));
  const separator = language === 'en' ? ', ' : '、';

  return <>
    <div className="toolbar match-toolbar lobby-filters">
      <input type="search" aria-label={t('搜索队伍')} placeholder={t('搜索队名')} value={query}
        onChange={(event) => setQuery(event.target.value)}/>
      <SelectBox aria-label={t('组队状态')} value={status} onChange={(event) => {
        setStatus(event.target.value);
        if (event.target.value === 'completed') setRole('');
      }}>
        <option value="">{t('全部队伍')}</option>
        <option value="recruiting">{t('正在招募')}</option>
        <option value="completed">{t('已成队')}</option>
      </SelectBox>
      <SelectBox aria-label={t('空缺分工')} value={role} disabled={status === 'completed'}
        onChange={(event) => setRole(event.target.value)}>
        <option value="">{t('全部空缺分工')}</option>
        {roles.map((item) => <option key={item} value={item}>{t(item)}</option>)}
      </SelectBox>
    </div>
    {matches.length ? <div className="roster-list">{matches.map(team => <article key={team.id} className="roster-card recruiting-card">
    <div className="team-card-top">
      <span className="role-stamp">{team.completed ? t('已成队') : t('缺 {role}', {
        role: team.openings.map((opening) => t(opening)).join(separator),
      })}</span>
      <span className="mono small">{t('{count}/3 人', { count: team.members.length })}</span>
    </div>
    <h2>{team.name}</h2><p className="roster-meta">{[team.track, team.goal, team.collaboration].filter(Boolean).map((value) => t(value)).join(' · ')}</p>
    <p>{team.description}</p><p className="small">{t('现有队员')} · {team.members.map((member) =>
      t('{name}（{role}）', { name: member.name, role: t(member.role) })).join(separator)}</p>
    <div className="row match-actions"><Button className="sm" onClick={() => show({kind:'team', id:team.id})}>{t("查看队伍与需求")}<ArrowUpRight size={14}/></Button></div>
  </article>)}</div> : <Empty title={t('没有符合条件的队伍')}/>}
  </>;
}

export function Market({ page, state, launch, show, go, onSelectAdvisor }) {
  const { t } = useLanguage();
  const section = sections[page];
  const Icon = section.icon;
  const browse = !!state.viewer?.profile;
  const teams = state.teams;
  const count = page === 'advisors' ? state.advisors?.length ?? 0 : page === 'recruiting' ? teams.length : state.people.length;
  return <section className="lobby-page">
    <header className="page-mast"><div><h1>{t("组队大厅")}</h1><p>{t(section.intro)}</p></div>
      {page !== 'opportunities' && (page === 'advisors' ? !!state.viewer : browse) && <div className="roster-count"><Icon size={24}/><strong>{count}</strong>
        <span>{page === 'advisors' ? t("位导师") : page === 'recruiting' ? t("支队伍") : t("位同学")}</span></div>}</header>
    <nav className="lobby-tabs" aria-label={t("大厅模块")}>{Object.entries(sections).map(([id,item]) => {
      const TabIcon = item.icon;
      return <a key={id} href={item.href} aria-current={page === id ? 'page' : undefined}><TabIcon size={17} aria-hidden="true"/>{t(item.label)}</a>;
    })}<a href="#/library"><BookOpen size={17} aria-hidden="true" />{t('学习资料中心')}</a></nav>
    {page === 'opportunities' ? <Opportunities/> :
      page === 'advisors' ? <AdvisorsPage viewer={state.viewer} team={state.myTeam} onLogin={() => show({kind:'login'})} onSelect={onSelectAdvisor}/> :
      !browse ? <Empty title={t(state.viewer ? '完善个人资料后浏览' : '登录后浏览' + section.label + '信息')}
        action={<Button onClick={() => state.viewer ? go('prefs') : show({kind:'login'})}>{state.viewer ? t("编辑个人资料") : t("登录")}</Button>}/> :
      page === 'recruiting' ? <RecruitingTeams teams={teams} show={show}/> : <SoloDirectory {...{state, launch, show}}/>}
  </section>;
}
