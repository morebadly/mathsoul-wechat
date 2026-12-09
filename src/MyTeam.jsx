import { availableExchangeModes, exchangeModes, missingRegistrationField, statusLabels } from '../shared/options.js';
import { AdvisorInfo } from './AdvisorFields.jsx';
import { MemberSlots } from './Forms.jsx';
import { Button, Empty, RoleChip, useSubmit } from './ui.jsx';
import { useLanguage } from './i18n.jsx';

function RequestRow({ entry, onResolve, onEditProfile, onExchange, viewer }) {
  const { t, feedback } = useLanguage();
  const { submit, pending, error } = useSubmit((action) => onResolve(entry.id, action, entry.connection));
  const application = entry.kind === 'application';
  const incoming = entry.connection ? entry.incoming : application === !!entry.asCaptain;
  const who = entry.connection ? entry.name : entry.asCaptain ? entry.personName : entry.teamName;
  const mode = exchangeModes[entry.exchangeMode];
  const subject = t(mode?.label ?? '联系方式');
  const label = entry.connection ? t(incoming ? '想交换{subject}' : '你申请交换{subject}', { subject })
    : t(entry.asCaptain ? (application ? '申请入队' : '收到你的邀请') : (application ? '你已申请' : '邀请你入队'));
  const academicDetails = [entry.personGrade, entry.personMajor].filter(Boolean).join(' · ');
  const registration = viewer?.registration;
  const missingPhone = entry.connection && entry.sharesPhone && !registration?.phone;
  const missingWechat = mode?.fields.includes('wechat') && !registration?.wechat;
  const missing = (mode && missingRegistrationField(viewer ?? undefined)) || (missingPhone && '电话号码') || (missingWechat && '微信号');
  return <li className="request-row">
    <div className="request-info">
      <div className="request-title"><strong>{who}</strong><span>{label}</span>{entry.role && <RoleChip role={entry.role} />}</div>
      {entry.email && <a href={`mailto:${entry.email}`}>{entry.email}</a>}
      {entry.phone && <p>{t("电话")}{" "}<a href={`tel:${entry.phone.replace(/[ ()-]/g, '')}`}>{entry.phone}</a></p>}
      {entry.wechat && <p>{t("微信号")}{" "}{entry.wechat}</p>}
      {entry.connection && incoming && entry.status === 'pending' && <p className="muted small">
        {mode ? t('同意后，双方可查看彼此的{subject}。', { subject }) :
          entry.sharesPhone ? t("同意后，双方可查看彼此的电话号码、邮箱和已填写的微信号。") : t("同意后，双方可查看彼此的邮箱。")}
      </p>}
      {!!entry.asCaptain && academicDetails && <p className="muted">{academicDetails}</p>}
      {!!entry.asCaptain && entry.personSkills && <p className="muted">{entry.personSkills}</p>}
      {entry.message && <p className="long-text">{entry.message}</p>}
      {error && <p className="form-error" role="alert">{feedback(error)}</p>}
    </div>
    <span className={`request-status ${entry.status === 'pending' ? 'request-status--pending' : ''}`}>
      {entry.connection && entry.status === 'accepted' ? t("已交换") : t(statusLabels[entry.status])}
    </span>
    {entry.status === 'pending' && <div className="request-actions">
      {incoming ? <>
        <Button variant="outline" disabled={pending} onClick={() => submit('decline')}>{t("婉拒")}</Button>
        {missing ? <Button onClick={onEditProfile}>{t('先填写{field}', { field: t(missing) })}</Button> :
          <Button disabled={pending} onClick={() => submit('accept')}>{entry.connection ? t("同意交换") : t("接受")}</Button>}
      </> : <Button variant="outline" disabled={pending} onClick={() => submit('withdraw')}>{t("撤回")}</Button>}
    </div>}
    {entry.canUpgrade && <Button variant="outline" onClick={() => onExchange(entry.otherUserId)}>{t("继续交换联系方式")}</Button>}
  </li>;
}

function TeammateContact({ contact, onExchange, onInbox }) {
  const { t } = useLanguage();
  const { phone, wechat, pending, modes } = contact;
  return <>
    {phone && <div className="small">{t('电话')} <a href={`tel:${phone.replace(/[ ()-]/g, '')}`}>{phone}</a></div>}
    {wechat && <div className="small">{t('微信号')} {wechat}</div>}
    {pending ? <div className="row match-actions">
      <Button variant="outline" className="sm" onClick={onInbox}>
        {t(pending === 'incoming' ? '处理交换申请' : '查看交换申请')}
      </Button>
    </div> : modes.length > 0 && <div className="row match-actions">
      <Button variant="outline" className="sm" onClick={onExchange}>
        {t(phone || wechat ? '继续交换联系方式' : '申请交换联系方式')}
      </Button>
    </div>}
  </>;
}

export function MyTeam({ state, inboxOnly, show, launch, go, onResolve, notify }) {
  const { t } = useLanguage();
  const { viewer, myTeam } = state;
  const connections = inboxOnly ? state.connections ?? [] : [];
  const otherUser = (entry) => entry.senderId === viewer?.id ? entry.recipientId : entry.senderId;
  const byPeer = new Map();
  for (const entry of connections) {
    const peerId = otherUser(entry);
    if (!byPeer.has(peerId)) byPeer.set(peerId, []);
    byPeer.get(peerId).push(entry);
  }
  const requests = [...state.requests, ...connections.map((entry) => {
    const peerId = otherUser(entry);
    const exchanges = byPeer.get(peerId);
    return { ...entry, connection: true, incoming: entry.recipientId === viewer?.id, otherUserId: peerId,
      canUpgrade: entry === exchanges.find(({ status }) => status === 'accepted') && availableExchangeModes(exchanges).length > 0 };
  })];
  const captain = myTeam && myTeam.captainId === viewer?.id;
  const [active, history] = [requests.filter((entry) => entry.status === 'pending'),
    requests.filter((entry) => entry.status !== 'pending')];
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/#/join/${myTeam.inviteCode}`);
      notify('邀请链接已复制。');
    } catch {
      notify('可选中页面上的邀请码手动复制。');
    }
  }

  return <section>
    <header className="team-heading"><h2>{inboxOnly ? t("申请与通知") : myTeam?.name ?? t("我的队伍")}</h2>
      {!inboxOnly && viewer && !myTeam && <p className="sub">{t("你还没有加入队伍。可以建队，或用邀请码加入。")}</p>}
    </header>
    {!viewer ? <Empty title={inboxOnly ? t("登录后查看申请与通知") : t("登录后查看组队信息")} action={<Button onClick={() => show({ kind: 'login' })}>{t("登录")}</Button>} /> :
      <>
        {!inboxOnly && (myTeam ? <>
          <div className="row team-summary">
            <span className="pill">{t(myTeam.track)}</span><span className="pill">{t('{count}/3 人', { count: myTeam.members.length })}</span>
            {myTeam.openings.length ? <span className="pill warn">{t('还差 {count} 人成队', { count: myTeam.openings.length })}</span>
              : <span className="pill ok">{t("已成队")}</span>}
            {!myTeam.recruiting && <span className="pill">{t("已关闭招募")}</span>}
          </div>
          {captain && !!myTeam.openings.length && <div className="card hi invite-step">
            <h2>{t('邀请队员 · 还差 {count} 人', { count: myTeam.openings.length })}</h2>
            <div className="grid2 invite-options">
              <div><b>{t("发给认识的人")}</b><p className="muted small">{t("把邀请链接或邀请码发给想一起参赛的人。")}</p>
                <div className="row match-actions"><span className="code">{myTeam.inviteCode}</span></div>
                <div className="row match-actions"><Button className="sm" onClick={copyCode}>{t("复制邀请链接")}</Button>
                  <Button variant="plain" className="sm" onClick={() => show({ kind: 'regenerate' })}>{t("换一个邀请码")}</Button></div></div>
              <div><b>{t("还没找到人？")}</b><p className="muted small">{t("去看系统推荐的队友，看中了直接邀请。")}</p>
                <div className="row match-actions"><Button variant="outline" className="sm" onClick={() => go('pack')}>{t("抽卡找队友 →")}</Button></div></div>
            </div>
          </div>}
          <div className="grid2">
            <div className="card"><h2>{t("队员")}</h2>
              <MemberSlots team={myTeam} onRemove={captain
                ? (id) => show({ kind: 'remove-member', teamId: myTeam.id, id }) : undefined}
                onEditRole={captain ? (id) => show({ kind: 'edit-member-role', teamId: myTeam.id, id }) : undefined}
                renderContact={({ userId, contactExchange }) => userId !== viewer.id && <>
                  <div className="row match-actions"><Button variant="outline" className="sm" data-message-peer={userId}
                    onClick={() => launch({ kind: 'message', id: userId })}>{t('发私信')}</Button></div>
                  {contactExchange && <TeammateContact contact={contactExchange} onInbox={() => go('inbox')}
                    onExchange={() => launch({ kind: 'connect', id: userId })} />}
                </>} />
              <div className="row match-actions">
                {captain && myTeam.members.length > 1 && <Button variant="outline" className="sm"
                  onClick={() => show({ kind: 'transfer-captain', teamId: myTeam.id })}>{t('转让队长')}</Button>}
                <Button variant="danger" className="sm"
                onClick={() => show({ kind: captain ? 'disband' : 'leave' })}>
                {captain ? t("解散队伍") : t("退出队伍")}
              </Button></div></div>
            <div className="card"><h2>{t("队伍信息")}</h2>
              <p className="muted small">{[myTeam.school, myTeam.goal, myTeam.collaboration].filter(Boolean).map((value) => t(value)).join(' · ')}</p>
              <p className="long-text">{myTeam.description}</p>
              <h3 className="match-actions">{t("指导老师")}</h3>
              {myTeam.advisor ? <AdvisorInfo advisor={myTeam.advisor} /> : <p className="muted small">{t("暂未设置")}</p>}
              {captain && <div className="row match-actions">
                <Button variant="outline" className="sm" onClick={() => show({ kind: 'edit' })}>{t("编辑队伍")}</Button>
              </div>}</div>
          </div>
        </> : <div className="grid2 choose">
          <div className="card hi choice"><h2>{t("我来建队")}</h2>
            <p className="muted small">{t("已经有想法，或者已经有想一起参赛的人。建好队伍后，可以分享邀请链接或摇队友。")}</p>
            <div className="row match-actions"><Button className="sm" onClick={() => launch({ kind: 'create' })}>{t("建一支队伍 →")}</Button></div></div>
          <div className="card choice"><h2>{t("我想加入一支队伍")}</h2>
            <p className="muted small">{t('有邀请码可以直接加入，也可以在大厅查看正在招募的队伍。')}</p>
            <div className="row match-actions"><Button variant="outline" className="sm" onClick={() => launch({ kind: 'join' })}>{t("输入邀请码")}</Button>
              <Button variant="plain" className="sm" onClick={() => go('recruiting')}>{t("找队伍 →")}</Button></div></div>
        </div>)}
        <section className="team-requests" aria-labelledby="request-heading">
          <h2 id="request-heading">{t("申请与邀请")}</h2>
          {requests.length ? <ul className="list request-list">
            {[...active, ...history].map((entry) => <RequestRow key={`${entry.connection ? 'contact' : 'team'}-${entry.id}`}
              entry={entry} onResolve={onResolve} viewer={viewer}
              onEditProfile={() => go('prefs')} onExchange={(id) => launch({ kind: 'connect', id })} />)}
          </ul> : <p className="empty">{t("暂无申请或邀请")}</p>}
        </section>
      </>}
  </section>;
}
