import { useEffect, useRef } from 'react';
import { ArrowRight, ArrowUpRight, KeyRound, Pencil, ShieldCheck, UsersRound } from 'lucide-react';
import { CardFace } from './pack/TeammateCard.jsx';
import { AdminLoginForm, StudentAuthForm } from './AuthForms.jsx';
import { MyTeam } from './MyTeam.jsx';
import { TeamAdminPage } from './TeamAdminPage.jsx';
import { StudentAdminPage } from './StudentAdminPage.jsx';
import { Button } from './ui.jsx';
import { useLanguage } from './i18n.jsx';

export function PersonalPage({ page, state, ...actions }) {
  const { t } = useLanguage();
  const { viewer, myTeam } = state;
  const profile = viewer?.profile;
  const teamSection = useRef(null);
  const inbox = page === 'inbox';
  useEffect(() => {
    if (page === 'team' || page === 'inbox') teamSection.current?.scrollIntoView({block:'start'});
  }, [page]);
  const edit = () => viewer ? actions.go('prefs') : actions.show({kind:'login'});
  const poolStatus = myTeam ? '已入队' : profile?.visible ? '已加入卡池' : '未加入卡池';

  return <div className="profile-home">
    <section className="profile-hero" aria-labelledby="profile-title">
      <div className="profile-copy">
        <span className="print-label">{t("个人主页")}</span>
        <h1 id="profile-title">{profile?.name || (viewer ? t("我的个人主页") : t("我的名片"))}</h1>
        {profile ? <>
          <p className="academic-line">{[t(profile.school), profile.grade, profile.major].filter(Boolean).join(' · ')}</p>
          {profile.bio && <p className="profile-bio">{profile.bio}</p>}
          {profile.skills && <div className="tags">{profile.skills.split(/[、,，]/).filter(Boolean).map((s,i) => <span key={i}>{s.trim()}</span>)}</div>}
        </> : <p className="profile-bio">{viewer ? t("填写分工、技能和参赛偏好，生成你的队友名片。") : t("登录后，在这里编辑个人资料、生成队友名片，和队伍一起为比赛做准备。")}</p>}
        <div className="row profile-actions">
          <Button onClick={edit}>{viewer ? <Pencil size={16}/> : <KeyRound size={16}/>}
            {profile ? t("编辑个人资料") : viewer ? t("填写我的资料") : t("登录个人主页")}</Button>
          <a className="btn ghost" href={viewer ? '#/profile/team' : '#/lobby'}>{viewer ? t("我的队伍") : t("浏览队友名册")}<ArrowRight size={16}/></a>
        </div>
      </div>
      <div className="profile-art">
        {profile ? <div className="mate-card personal-card" aria-label={t("我的个人名片")}><CardFace person={{...profile,id:viewer.id}}/></div>
          : <div className="identity-print"><img src="/brand/mathsoul.png" alt={t("MathSoul 的 π 精灵")}/><strong>MathSoul</strong></div>}
        <span className="art-caption">{profile ? t('我的名片 · {status}', { status: t(poolStatus) }) : t("个人名片 · 待生成")}</span>
      </div>
    </section>
    {profile && <dl className="profile-strip">
      {[['队内分工',profile.role],['参赛目标',profile.goal],['赛题方向',profile.track],['协作方式',profile.collaboration]].map(([k,v]) =>
        <div key={k}><dt>{t(k)}</dt><dd>{t(v || '待填写')}</dd></div>)}
    </dl>}
    <div className="profile-team" ref={teamSection}>
      <nav className="profile-tabs" aria-label={t("个人组队事务")}>
        <a href="#/profile/team" aria-current={!inbox ? 'page' : undefined}><UsersRound size={17}/>{t("我的队伍")}</a>
        <a href="#/profile/inbox" aria-current={inbox ? 'page' : undefined}>{t("申请与通知")}<ArrowUpRight size={15}/></a>
      </nav>
      <MyTeam inboxOnly={inbox} {...{state,...actions}}/>
    </div>
  </div>;
}

export function AccountPage({ page, state, refresh, logout, go }) {
  const { t } = useLanguage();
  const { viewer } = state;
  const admin = viewer?.isAdmin;
  return <section className="account-page">
    <header className="page-mast"><div><h1>{viewer ? t("账号管理") : t("登录与注册")}</h1>
      <p>{viewer ? t("管理当前账号和访问权限。") : t("注册学生账号，报名参赛和寻找队友。")}</p></div><KeyRound size={46} aria-hidden="true"/></header>
    <div className="account-grid">
      <section className="card account-login"><h2>{viewer ? t("当前账号") : t("参赛同学")}</h2>
        {viewer ? <><strong className="account-name">{viewer.username || viewer.profile?.name || viewer.email}</strong>
          {viewer.profile?.name && viewer.email && <p>{viewer.email}</p>}<p className="muted">{admin ? t("管理员") : t("参赛同学")}</p>
          <div className="row"><a className="btn pri" href={admin ? '#/account/admin' : '#/profile'}>{admin ? t("队伍管理") : t("个人主页")}<ArrowRight size={16}/></a>
          <Button variant="outline" onClick={logout}>{t("退出登录")}</Button></div></> :
          <StudentAuthForm key={page} initialMode={page === 'register' ? 'register' : 'login'}
            onLogin={async (mode) => { const next = await refresh(); go(mode === 'register' || !next.viewer?.profile ? 'prefs' : 'profile'); }} />}
      </section>
      <details key={page + String(admin)} className="card admin-access" open={admin || page === 'admin' || page === 'admin-students' ? true : undefined}>
        <summary><ShieldCheck size={20}/>{admin ? t("管理工具") : t("管理员登录")}</summary>
        {admin ? <div className="row"><a className="btn ghost" href="#/account/admin">{t("队伍管理")}</a>
          <a className="btn ghost" href="#/account/students">{t("学号管理")}</a></div> :
          <AdminLoginForm enabled={state.adminLogin} onLogin={async () => {
            await refresh();
            if (page !== 'admin-students') go('admin');
          }} />}
      </details>
    </div>
    {admin && page === 'admin' && <div className="admin-work"><TeamAdminPage/></div>}
    {admin && page === 'admin-students' && <div className="admin-work"><StudentAdminPage/></div>}
  </section>;
}
