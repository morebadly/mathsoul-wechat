import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookOpen, Check, ArrowUpRight, Megaphone, MessageCircle } from 'lucide-react';
import { PackPage } from './pack/PackPage.jsx';
import { availableExchangeModes, missingRegistrationField, siteName } from '../shared/options.js';
import { StudentAuthForm } from './AuthForms.jsx';
import { api } from './api.js';
import { Market } from './Market.jsx';
import { LearningLibrary } from './LearningLibrary.jsx';
import { MessagesPage } from './MessagesPage.jsx';
import { AccountPage, PersonalPage } from './MemberPages.jsx';
import { ContactExchangeForm, JoinForm, MemberRoleForm, PersonDetail, ProfilePage, RequestForm, TeamDetail, TeamForm } from './Forms.jsx';
import { Button, Dialog, Empty, Field, Form, SelectBox } from './ui.jsx';
import { useLanguage } from './i18n.jsx';

const routes = {
  pack: '#/', directory: '#/lobby', profile: '#/profile', prefs: '#/profile/edit',
  recruiting: '#/lobby/teams', advisors: '#/lobby/advisors',
  opportunities: '#/lobby/opportunities',
  team: '#/profile/team', inbox: '#/profile/inbox', messages: '#/messages', library: '#/library', account: '#/account',
  register: '#/register',
  admin: '#/account/admin', 'admin-students': '#/account/students',
};
const oldRoutes = {
  '#/teams': 'recruiting', '#/team': 'directory', '#/directory': 'directory', '#/profile/advisors': 'advisors',
  '#/prefs': 'profile', '#/people': 'pack', '#/advisors': 'advisors', '#/inbox': 'inbox',
  '#/admin': 'admin', '#/admin/students': 'admin-students',
};
const requiresTeamless = ['create', 'join', 'apply'];
const requiresRegistration = [...requiresTeamless, 'invite', 'connect'];
const sharedCode = () => /^#\/join\/([a-z\d]+)$/i.exec(window.location.hash)?.[1];
const messagePeer = () => Number(/^#\/messages\/([1-9]\d*)$/.exec(window.location.hash)?.[1]) || null;
const currentPage = () => Object.keys(routes).find(key => routes[key] === window.location.hash)
  ?? oldRoutes[window.location.hash] ?? (messagePeer() ? 'messages' : sharedCode() ? 'team' : 'pack');

function readRoute() {
  const peerId = messagePeer();
  const saved = window.history.state?.mathSoulChatOrigin;
  return { page: currentPage(), hash: window.location.hash, peerId,
    origin: peerId && saved?.peerId === peerId ? saved : null };
}

function Header({ page, state }) {
  const { t, language, toggleLanguage } = useLanguage();
  const section = ['prefs','team'].includes(page) ? 'profile' :
    ['advisors','recruiting','opportunities'].includes(page) ? 'directory' : ['register','admin','admin-students'].includes(page) ? 'account' : page;
  const items = [['pack','抽卡找队友'],['directory','组队大厅'],['profile','个人主页'],['library','学习资料中心'],['inbox','申请与通知'],['messages','私信'],
    ['account', state?.viewer ? '账号管理' : '登录 / 注册']];
  const pending = (state?.requests ?? []).filter(r => r.status === 'pending' && (r.kind === 'application') === !!r.asCaptain).length
    + (state?.connections ?? []).filter(r => r.status === 'pending' && r.recipientId === state.viewer?.id).length;
  return <header className="top">
    <a href="#/" className="brand"><img src="/brand/mathsoul.png" width="44" height="44" alt=""/>{siteName}</a>
    <nav id="nav" aria-label={t("主导航")}>
      {items.map(([key,source]) => {
        const label = t(source);
        const count = key === 'inbox' ? pending : key === 'messages' ? state?.unreadMessages ?? 0 : 0;
        const Icon = key === 'inbox' ? Megaphone : key === 'messages' ? MessageCircle : key === 'library' ? BookOpen : null;
        const title = count ? t(key === 'inbox' ? '申请与通知 · {count} 项待处理' : '私信 · {count} 条未读', { count }) : label;
        return <a key={key} href={routes[key]} aria-current={section === key ? 'page' : undefined}
        className={section === key ? 'on' : undefined} data-nav={key}
        aria-label={Icon ? title : undefined} title={Icon ? title : undefined}>
        {Icon ? <><Icon size={20} aria-hidden="true"/>{key === 'library' && <span className="library-nav-label">{label}</span>}
          {count > 0 && <span className="notification-count">{count > 99 ? '99+' : count}</span>}</> : label}
        {key === 'account' && <ArrowUpRight size={15}/>}</a>;
      })}
      <button className="nav-language" type="button" onClick={toggleLanguage}
        aria-label={language === 'en' ? 'Switch to Chinese' : '切换为英文'}>
        <span lang={language === 'en' ? 'zh-CN' : 'en'}>{language === 'en' ? '中文' : 'English'}</span>
      </button>
    </nav>
  </header>;
}

export function App() {
  const { t, feedback } = useLanguage();
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [route, setRoute] = useState(readRoute);
  const { page, peerId } = route;
  const [modal, show] = useState(null);
  const [afterProfile, setAfterProfile] = useState(null);
  const [notice, setNotice] = useState(null);
  const refreshNumber = useRef(0);
  const noticeTimer = useRef(null);
  const handledCode = useRef(null);
  const sourceMain = useRef(null);
  const viewerId = state?.viewer?.id;
  const chatOrigin = viewerId && route.origin?.viewerId === viewerId ? route.origin : null;
  const updateUnread = useCallback((count) => {
    setState((current) => current?.viewer && current.viewer.id === viewerId && current.unreadMessages !== count
      ? { ...current, unreadMessages: count } : current);
  }, [viewerId]);

  useEffect(() => {
    if (!viewerId) return undefined;
    let active = true;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const result = await api('/messages/unread');
        if (active) updateUnread(result.unreadMessages);
      } catch { /* The next refresh will retry. */ }
    }, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [viewerId, updateUnread]);

  async function refresh() {
    const number = ++refreshNumber.current;
    const result = await api('/state');
    if (number === refreshNumber.current) {
      setState(result);
      setLoadError('');
    }
    return result;
  }

  useEffect(() => {
    refresh().catch((error) => setLoadError(error.message));
    const focus = () => refresh().catch(() => {});
    window.addEventListener('focus', focus);
    return () => window.removeEventListener('focus', focus);
  }, []);

  useEffect(() => {
    function openInvite(snapshot) {
      const code = sharedCode();
      if (snapshot && code && code !== handledCode.current) {
        handledCode.current = code;
        launch({ kind: 'join', code }, snapshot);
      }
    }
    openInvite(state);
    const handleHash = () => openInvite(state);
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [state]);

  useEffect(() => {
    function handleHash() {
      const next = readRoute();
      setRoute((previous) => next.hash === previous.hash ? previous : {
        ...next, returning: previous.origin?.hash === next.hash ? previous.origin : null,
      });
    }
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  useLayoutEffect(() => {
    const origin = route.returning;
    if (origin && origin.viewerId === viewerId) {
      const opener = sourceMain.current?.querySelector(`[data-message-peer="${origin.peerId}"]`);
      const top = opener && origin.openerTop != null ? window.scrollY + opener.getBoundingClientRect().top - origin.openerTop : origin.scrollY;
      window.scrollTo({ top, behavior: 'instant' });
      opener?.focus({ preventScroll: true });
      if (origin.card) show(origin.card);
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
      if (route.peerId) document.getElementById('main-content')?.focus({ preventScroll: true });
    }
  }, [route, viewerId]);

  function go(id) {
    window.location.hash = routes[id];
  }

  function openConversation(id, accountId) {
    const target = routes.messages + '/' + id;
    if (window.location.hash === target) return;
    const opener = sourceMain.current?.querySelector(`[data-message-peer="${id}"]`);
    const origin = { page, hash: window.location.hash, peerId: id, viewerId: accountId,
      scrollY: window.scrollY, openerTop: opener?.getBoundingClientRect().top ?? null,
      card: modal?.kind === 'person' && modal.id === id ? modal : null };
    window.history.pushState({ mathSoulChatOrigin: origin }, '', target);
    show(null);
    setRoute(readRoute());
  }

  function notify(message) {
    setNotice(message);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 4000);
  }

  function launch(intent, snapshot = state) {
    if (!snapshot.viewer) return show({ kind: 'login', resume: intent });
    if (intent.kind === 'message' && snapshot.viewer.profile) {
      openConversation(intent.id, snapshot.viewer.id);
      return;
    }
    if (requiresTeamless.includes(intent.kind) && snapshot.myTeam) {
      show(null);
      go('team');
      return notify('你已经在一支队伍里。');
    }
    const { profile, hasStudentId } = snapshot.viewer;
    const missing = intent.kind === 'message' ? '报名资料' : requiresRegistration.includes(intent.kind) ? missingRegistrationField(snapshot.viewer)
      : !profile ? '组队偏好' : !hasStudentId ? '学号' : null;
    if (missing) {
      setAfterProfile(intent);
      show(null);
      go('prefs');
      return notify(`请先填写${missing}。`);
    }
    show(intent);
  }

  async function update(path, method, body, message) {
    await api(path, method, body);
    const result = await refresh();
    if (message) notify(message);
    return result;
  }

  async function finish(path, method, body, message, target) {
    const next = await update(path, method, body, message);
    show(null);
    if (target) go(target);
    return next;
  }

  async function logout() {
    try {
      await finish('/auth/logout', 'POST', undefined, '已退出登录。', 'account');
      setAfterProfile(null);
    } catch (error) {
      notify(error.message);
    }
  }

  function dialogContent() {
    if (!state || !modal) return null;
    const { viewer, myTeam, requests, advisors = [] } = state;
    const { kind, id } = modal;
    const profile = viewer?.profile;
    const team = [...state.teams, ...(state.relatedTeams ?? []), myTeam].find((item) => item?.id === id);
    const person = state.people.find((item) => item.id === id);
    if (kind === 'login') return [t('MathSoul 学生账号'), <StudentAuthForm onLogin={async (mode) => {
      const next = await refresh();
      show(null);
      if (modal.resume) launch(modal.resume, next);
      else if (mode === 'register' || !next.viewer?.profile) go('prefs');
    }} />];
    if (kind === 'team' && team) return [team.name, <TeamDetail {...{ team, viewer, myTeam, requests, show, launch, go }} />];
    if (kind === 'person' && person) return [person.name, <PersonDetail skin={modal.skin} {...{ person, state, launch, show, go }} />];
    if (kind === 'connect') {
      const exchanges = (state.connections ?? []).filter((entry) => entry.senderId === id || entry.recipientId === id);
      const teammate = myTeam?.members.find((member) => member.userId === id && id !== viewer?.id);
      const contact = person ?? teammate ?? exchanges.find((entry) => entry.status === 'accepted');
      const modes = availableExchangeModes(exchanges);
      if (contact && modes.length) return [t('向 {name} 申请交换联系方式', { name: contact.name }), <ContactExchangeForm
        viewer={viewer} modes={modes} preferredMode={modal.exchangeMode}
        onEditProfile={(exchangeMode) => {
          setAfterProfile({ kind, id, exchangeMode });
          show(null);
          go('prefs');
        }} onSend={(body) => finish(`/people/${id}/connect`, 'POST', body, '已发送交换申请。', 'inbox')} />];
    }
    if (kind === 'create') return [t('创建队伍'), <TeamForm profile={profile} advisors={advisors} onSave={async (body) => {
      const next = await finish('/teams', 'POST', body, '队伍已创建。', 'team');
      if (id && next.people.some((candidate) => candidate.id === id) && next.myTeam?.recruiting) {
        show({ kind: 'invite', id });
      }
    }} />];
    if (kind === 'join') return [t('加入一支队伍'), <JoinForm profile={profile} code={modal.code}
      onJoin={(body) => finish('/teams/join', 'POST', body, '已加入队伍。', 'team')} />];
    if (kind === 'edit' && myTeam) return [t('编辑队伍'), <TeamForm team={myTeam} profile={profile} advisors={advisors}
      onSave={(body) => finish(`/teams/${myTeam.id}`, 'PUT', body, '队伍已更新。')} />];
    if (kind === 'transfer-captain' && myTeam && myTeam.id === modal.teamId && myTeam.captainId === viewer?.id) {
      const teammates = myTeam.members.filter((member) => member.userId !== viewer.id);
      if (teammates.length) return [t('转让队长'), <Form label={t('确认转让')}
        secondary={<Button variant="outline" onClick={() => show(null)}>{t('取消')}</Button>}
        onSubmit={({ memberId }) => finish(`/teams/${myTeam.id}/captain`, 'PUT', { memberId }, '队长已转让。')}>
        <Field label={t('新队长')}><SelectBox name="memberId" defaultValue="" required>
          <option value="" disabled>{t('选择一位队员')}</option>
          {teammates.map((member) => <option key={member.userId} value={member.userId}>
            {t('{name}（{role}）', { name: member.name, role: t(member.role) })}
          </option>)}
        </SelectBox></Field>
        <p>{t('新队长将接管队伍和待处理申请。你会留在队伍里，所有成员的分工保持不变。')}</p>
      </Form>];
    }
    if (kind === 'edit-member-role' && myTeam && myTeam.id === modal.teamId && myTeam.captainId === viewer?.id) {
      const member = myTeam.members.find((item) => item.userId === id);
      if (member) return [t('调整 {name} 的分工', { name: member.name }),
        <MemberRoleForm team={myTeam} member={member} requests={requests} onCancel={() => show(null)}
          onSave={(body) => finish(`/teams/${modal.teamId}/members/${id}/role`, 'PUT', body, '队内分工已更新。')} />];
    }
    if (kind === 'remove-member' && myTeam && myTeam.id === modal.teamId && myTeam.captainId === viewer?.id) {
      const member = myTeam.members.find((item) => item.userId === id && item.userId !== myTeam.captainId);
      if (member) return [t('移出 {name}', { name: member.name }),
        <Form label={t("确认移出")} submitVariant="danger"
          secondary={<Button variant="outline" onClick={() => show(null)}>{t("取消")}</Button>}
          onSubmit={() => finish(`/teams/${modal.teamId}/members/${id}`, 'DELETE', undefined, '队员已移出。')}>
          <p>{t('移出后，{name} 将离开队伍，「{role}」分工会重新空出。', { name: member.name, role: t(member.role) })}</p>
        </Form>];
    }
    if ((kind === 'apply' && team?.openings.length) || (kind === 'invite' && person && myTeam?.openings.length)) {
      const invite = kind === 'invite';
      const requestedTeam = invite ? myTeam : team;
      return [invite ? t('邀请 {name} 入队', { name: person.name }) : t('申请加入「{name}」', { name: team.name }),
        <RequestForm kind={kind} team={requestedTeam} person={person} userRole={profile?.role}
          onSend={(body) => finish('/requests', 'POST',
            { ...body, teamId: requestedTeam.id, userId: person?.id, kind: invite ? 'invitation' : 'application' },
            invite ? '邀请已发送。' : '申请已提交。', 'team')} />];
    }
    const teamActions = {
      regenerate: ['更新邀请码', '更新后，之前分享的邀请码将失效。', 'code', '邀请码已更新。'],
      disband: ['解散队伍', '队员将离队，邀请码与待处理的申请和邀请将失效。', 'disband', '队伍已解散。'],
      leave: ['退出队伍', '你的分工会重新空出。', 'leave', '你已退出队伍。'],
    };
    const action = teamActions[kind];
    if (action && myTeam) {
      const [title, text, path, message] = action;
      return [t(title), <Form label={t(title)}
        onSubmit={() => finish(`/teams/${myTeam.id}/${path}`, 'POST', undefined, message)}><p>{t(text)}</p></Form>];
    }
    return [t('信息已更新'), <p className="muted">{t("这条信息当前不可用，请返回查看最新状态。")}</p>];
  }

  const dialog = dialogContent();
  const isPackPage = page === 'pack';
  const isChatPage = page === 'messages' && peerId;
  const sourcePage = chatOrigin?.page ?? page;
  const sourcePeer = chatOrigin ? null : peerId;
  const renderMessages = (id, visible = true, back = null) => <MessagesPage key={`${viewerId}:${id}`}
    viewer={state.viewer} peerId={id} visible={visible} back={back} onOpen={(target) => openConversation(target, viewerId)}
    onLogin={() => show({ kind: 'login' })} onProfile={() => go('prefs')} onUnread={updateUnread} />;
  return <>
    <a className="skip-link" href="#main-content" onClick={(event) => {
      event.preventDefault();
      document.getElementById('main-content')?.focus();
    }}>{t("跳转到正文")}</a>
    <Header page={page} state={state} />
    <main id={chatOrigin ? undefined : 'main-content'} ref={sourceMain} hidden={!!chatOrigin}
      tabIndex={-1} className={isPackPage ? 'studio-main' : isChatPage && !chatOrigin ? 'messages-main' : undefined}>
      {state ? <>
        {sourcePage === 'pack' && <PackPage key={state.viewer?.id ?? 'guest'} {...{state, refresh, show, go}} />}
        {['directory','recruiting','advisors','opportunities'].includes(sourcePage) && <Market key={sourcePage + (state.viewer?.id ?? 'guest')}
          page={sourcePage} {...{ state, launch, show, go }}
          onSelectAdvisor={(id) => update(`/teams/${state.myTeam.id}/advisor`, 'PUT', { id }, '已更新队伍的指导老师。')} />}
        {['profile','team','inbox'].includes(sourcePage) && <PersonalPage key={state.viewer?.id ?? 'guest'}
          page={sourcePage} {...{state, show, launch, go, notify}}
          onResolve={(id, action, connection) => update(`/${connection ? 'connections' : 'requests'}/${id}`, 'POST', { action }, '已处理。')} />}
        {sourcePage === 'messages' && renderMessages(sourcePeer, !chatOrigin)}
        {sourcePage === 'library' && <LearningLibrary key={viewerId} viewer={state.viewer} onLogin={() => show({ kind: 'login' })} />}
        {['account','register','admin','admin-students'].includes(sourcePage) && <AccountPage key={state.viewer?.id ?? 'guest'}
          page={sourcePage} {...{state, refresh, logout, go}} />}
        {sourcePage === 'prefs' && <ProfilePage key={state.viewer?.id} viewer={state.viewer} show={show} onResumeChange={async (message) => {
          await refresh();
          notify(message);
        }} onSave={async (body) => {
          const next = await update('/profile', 'PUT', body, body.visible && !state.myTeam ? '报名已保存，你的名片已加入卡池。' : '组队报名已保存。');
          if (afterProfile) {
            setAfterProfile(null);
            launch(afterProfile, next);
          } else go('profile');
        }} />}
      </> : loadError ? <Empty title={feedback(loadError)} action={<Button onClick={() =>
        refresh().catch((error) => setLoadError(error.message))}>{t("重试")}</Button>} /> :
        <p className="loading" role="status">{t("正在加载组队站…")}</p>}
    </main>
    {chatOrigin && <main id="main-content" tabIndex={-1} className="messages-main">
      {renderMessages(peerId, true, { href: chatOrigin.hash || '#/', action: () => window.history.back() })}
    </main>}
    {!isPackPage && <footer className="foot"><span>{siteName}</span></footer>}
    {notice && <div className="toast" role="status"><Check size={19} aria-hidden="true" />{feedback(notice)}</div>}
    {dialog && <Dialog key={`${modal.kind}-${modal.id ?? ''}`} title={dialog[0]} onClose={() => show(null)}>{dialog[1]}</Dialog>}
  </>;
}
