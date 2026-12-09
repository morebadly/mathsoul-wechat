import { ArrowRight, Mail, Pencil } from 'lucide-react';
import { useState } from 'react';
import { collaborationOptions, defaultSchool, exchangeModes, goalLabels, goals, registrationGenders, roles,
  trackLabels, tracks } from '../shared/options.js';
import { AdvisorFields } from './AdvisorFields.jsx';
import { ResumeLink, ResumePanel } from './ResumePanel.jsx';
import { CardFace } from './pack/TeammateCard.jsx';
import { Button, Choices, Empty, Field, Form, RoleChip, SelectBox } from './ui.jsx';
import { useLanguage } from './i18n.jsx';

function PreferenceChips({ label, name, options, value, optionLabels }) {
  const { t } = useLanguage();
  return <fieldset className="f">
    <legend className="lb">{label}</legend>
    <div className="chips">{options.map((option) => <label key={option}>
      <input type="radio" name={name} value={option} defaultChecked={value === option} required />
      {t(optionLabels?.[option] ?? option)}
    </label>)}</div>
  </fieldset>;
}

export function ProfilePage({ viewer, show, onSave, onResumeChange }) {
  const { t } = useLanguage();
  const profile = viewer?.profile;
  const registration = viewer?.registration;
  const [studentId, setStudentId] = useState('');
  return <section>
    <header className="ph">
      <a className="back-profile" href="#/profile">{t("← 个人主页")}</a><h1>{t("编辑个人资料")}</h1>
      <p className="sub">{t("填写队友会看到的姓名、分工和技能。保存「同意寻找队友」后，未入队时其他同学可以发现你的名片。")}</p>
    </header>
    {!viewer ? <Empty title={t("登录后填写报名卡")} action={<Button onClick={() => show({ kind: 'login' })}>{t("登录报名")}</Button>} /> :
      <Form key={viewer.id} className="card top-offset signup-card" label={t("保存个人资料")} secondary={<a className="btn ghost" href="#/profile">{t("返回个人主页")}</a>}
        onSubmit={async ({ name, gender, enrollmentYear, phone, wechat, ...values }) => {
          await onSave({ ...values, visible: values.visible === 'on',
            name, registration: { gender, enrollmentYear, phone, wechat } });
          setStudentId('');
        }}>
        <fieldset className="f">
          <legend className="lb">{t("报名资料")}</legend>
          <div className="form-grid">
            <Field label={t("真实姓名")}><input name="name" required maxLength={64} autoComplete="name"
              defaultValue={registration?.name || profile?.name || viewer.username} placeholder={t("填写你的真实姓名")}
              aria-label={t("真实姓名")} aria-describedby="real-name-use" />
              <span id="real-name-use" className="hint">{t("用于队友名片、队伍名单和报名表。")}</span>
            </Field>
            <Choices label={t("性别")} name="gender" values={registrationGenders} value={registration?.gender} placeholder={t("请选择")} />
            <Field label={t("学校")}><input type="text" value={t(defaultSchool)} readOnly /></Field>
            <Field label={t("专业")}><input name="major" required maxLength={64}
              defaultValue={profile?.major} placeholder={t("填写你的专业")} /></Field>
            <Field label={t("入学年份")}><input name="enrollmentYear" required inputMode="numeric" maxLength={4}
              pattern="(19|20)[0-9]{2}" placeholder={t("例如 2026")} defaultValue={registration?.enrollmentYear} /></Field>
            <Field label={t("年级")}><input name="grade" required maxLength={20}
              defaultValue={profile?.grade} placeholder={t("例如 大二、研一")} /></Field>
            <Field label={t("学号")}>
              <input type="text" name="studentId" value={studentId} onChange={(event) => setStudentId(event.target.value)}
                required={!viewer.hasStudentId} maxLength={32} autoComplete="off" spellCheck={false}
                aria-label={t("学号")} aria-describedby="student-id-privacy"
                placeholder={viewer.hasStudentId ? t("已填写，可输入新学号") : t("填写你的学号")} />
              <span id="student-id-privacy" className="hint">{t("仅管理员可查看。修改后请用新学号登录。")}</span>
            </Field>
            <Field label={t("电话号码")}><input type="tel" name="phone" required autoComplete="tel" maxLength={32}
              defaultValue={registration?.phone} placeholder={t("填写手机或联系电话")} /></Field>
            <Field label={t("微信号（选填）")}><input type="text" name="wechat" maxLength={64} autoComplete="off"
              defaultValue={registration?.wechat} placeholder={t("填写可用于添加好友的微信号")} /></Field>
          </div>
          <p className="form-note">{t("管理员报名导出会使用电话。其他同学只在双方同意交换后，按所选项目查看电话或微信号。")}</p>
        </fieldset>
        <PreferenceChips label={t("你想在队伍里负责什么")} name="role" options={roles} value={profile?.role} />
        <PreferenceChips label={t("感兴趣的赛题方向")} name="track" options={tracks}
          optionLabels={trackLabels} value={profile?.track ?? '均可'} />
        <PreferenceChips label={t("参赛目标")} name="goal" options={goals} optionLabels={goalLabels} value={profile?.goal} />
        <PreferenceChips label={t("协作方式")} name="collaboration" options={collaborationOptions} value={profile?.collaboration} />
        <Field label={t("技能")}><input name="skills" maxLength={100} defaultValue={profile?.skills}
          placeholder={t("例如 Python、运筹优化、LaTeX")} /></Field>
        <Field label={t("个人介绍")}><textarea name="bio" maxLength={300} defaultValue={profile?.bio}
          rows={4} placeholder={t("可以写下你的经验和对队友的期待")} /></Field>
        <label className="check f check-row"><input type="checkbox" name="visible" defaultChecked={Boolean(profile?.visible ?? true)} />
          <span><strong>{t("同意寻找队友")}</strong><small>{t("未入队时向其他登录同学公开名片，可被抽取或在名册中找到。入队后自动移出，取消勾选并保存也可退出。")}</small></span>
        </label>
      </Form>}
    {viewer && <ResumePanel viewer={viewer} onChange={onResumeChange} />}
  </section>;
}

export function TeamForm({ team, profile, advisors, onSave }) {
  const { t } = useLanguage();
  return <Form label={team ? t("保存队伍") : t("创建队伍")} onSubmit={({
    advisorChoice, advisorName, advisorDepartment, advisorTitle, advisorFocus, advisorContact, ...values
  }) => {
    let advisor = null;
    if (advisorChoice === 'custom') {
      advisor = { kind: 'custom', name: advisorName, department: advisorDepartment,
        title: advisorTitle, focus: advisorFocus, contact: advisorContact };
    } else if (advisorChoice) {
      advisor = { kind: 'directory', id: advisorChoice };
    }
    return onSave({ ...values, recruiting: values.recruiting === 'on', advisor });
  }}>
    <div className="form-grid">
      <Field label={t("队名")}><input name="name" required maxLength={32} defaultValue={team?.name} /></Field>
      <Field label={t("学校或范围")}><input name="school" required maxLength={48} defaultValue={team?.school}
        placeholder={t("例如 开放跨校组队")} /></Field>
      {!team && <Choices label={t("队长分工")} name="role" values={roles} value={profile.role} />}
      <Choices label={t("赛题方向")} name="track" values={tracks} optionLabels={trackLabels} value={team?.track ?? profile.track} />
      <Choices label={t("参赛目标")} name="goal" values={goals} optionLabels={goalLabels}
        value={team ? team.goal : profile.goal} placeholder={t("选择参赛目标")} />
      <Choices label={t("协作方式")} name="collaboration" values={collaborationOptions}
        value={team ? team.collaboration : profile.collaboration} placeholder={t("选择协作方式")} />
    </div>
    <AdvisorFields advisor={team?.advisor} advisors={advisors} />
    <Field label={t("招募介绍")}><textarea name="description" rows={4} required maxLength={360}
      defaultValue={team?.description} placeholder={t("介绍队伍已有经验、备赛计划和想找的队友。")} /></Field>
    <label className="check f check-row"><input type="checkbox" name="recruiting" defaultChecked={team?.recruiting ?? true} />
      <span><strong>{t("开放组队招募")}</strong><small>{t("关闭后，待处理的申请与邀请将失效，仍可用邀请码组队。")}</small></span>
    </label>
  </Form>;
}

export function JoinForm({ profile, code, onJoin }) {
  const { t } = useLanguage();
  return <Form label={t("确认加入")} onSubmit={onJoin}>
    <Field label={t("邀请码")}><input name="code" required maxLength={20} defaultValue={code}
      autoCapitalize="characters" spellCheck={false} placeholder={t("输入队长给你的邀请码")} /></Field>
    <Choices label={t("你在队内的分工")} name="role" values={roles} value={profile.role} />
  </Form>;
}

export function MemberRoleForm({ team, member, requests, onSave, onCancel }) {
  const { t } = useLanguage();
  const [role, setRole] = useState(member.role);
  const changed = role !== member.role;
  const occupant = team.members.find((item) => item.role === role && item.userId !== member.userId);
  const affectedRequests = changed && requests.some((request) =>
    request.teamId === team.id && request.role === role && request.status === 'pending');
  const assignment = { name: member.name, role: t(role), previousRole: t(member.role), other: occupant?.name };

  return <Form label={t("保存分工")} submitDisabled={!changed}
    onSubmit={() => onSave({ role, previousRole: member.role, expectedOccupantId: occupant?.userId ?? null })}
    secondary={<Button variant="outline" onClick={onCancel}>{t("取消")}</Button>}>
    <Field label={t("队内分工")}><SelectBox value={role} onChange={(event) => setRole(event.target.value)}>
      {roles.map((option) => {
        const current = team.members.find((item) => item.role === option);
        return <option key={option} value={option}>{t(option)} · {current?.name ?? t("待补位")}</option>;
      })}
    </SelectBox></Field>
    {changed && <p className="form-note">
      {t(occupant ? '保存后，{name}负责{role}，{other}负责{previousRole}。'
        : '保存后，{name}负责{role}，「{previousRole}」待补位。', assignment)}
    </p>}
    {affectedRequests && <p className="form-note">{t("该分工的待处理申请和邀请会失效。")}</p>}
  </Form>;
}

export function MemberSlots({ team, onRemove, onEditRole, renderContact }) {
  const { t } = useLanguage();
  return <div>{roles.map((role) => {
    const member = team.members.find((item) => item.role === role);
    const email = team.contacts?.find((item) => item.userId === member?.userId)?.email;
    return <div key={role} className="member">
      <div><strong>{member?.name || t("待补位")}</strong>
        {member && <> <span className="muted small">{member.userId === team.captainId ? t("队长") : t("队员")}</span></>}
        {email && <a href={`mailto:${email}`} className="member-email"><Mail size={14} />{email}</a>}
        {member && renderContact?.(member)}
      </div><div className="row">
        {!!member?.hasResume && <ResumeLink userId={member.userId} className="btn sm" />}
        {onEditRole && member ? <button type="button" className="pill member-role-edit"
          aria-label={t('调整 {name} 的分工（{role}）', { name: member.name, role: t(role) })}
          onClick={() => onEditRole(member.userId)}>
          {t(role)}<Pencil size={12} aria-hidden="true" />
        </button> : <RoleChip role={role} />}
        {onRemove && member && member.userId !== team.captainId &&
          <Button variant="danger" className="sm" aria-label={t('移出 {name}', { name: member.name })}
            onClick={() => onRemove(member.userId)}>{t("移出")}</Button>}
      </div>
    </div>;
  })}</div>;
}

export function TeamDetail({ team, viewer, myTeam, requests, show, launch, go }) {
  const { t, language } = useLanguage();
  const pending = requests.some((request) => request.teamId === team.id && request.status === 'pending');
  return <div className="detail">
    <p className="detail-meta">{[team.school, team.track, team.goal, team.collaboration].filter(Boolean).map((value) => t(value)).join(' · ')}</p>
    <p className="long-text">{team.description}</p>
    {team.recruiting && team.openings.length > 0 && <p><strong>{t("队友需求")}</strong> · {team.openings.map((value) => t(value)).join(language === 'en' ? ', ' : '、')}
      {language === 'en' ? ' · ' : '，'}{t('共 {count} 个空位', { count: team.openings.length })}</p>}
    <h3>{t("队内分工")}</h3>
    <MemberSlots team={team} />
    <div className="form-actions">
      {myTeam?.id === team.id || pending
        ? <Button variant="outline" onClick={() => { show(null); go('team'); }}>{t("查看我的队伍")}{" "}<ArrowRight size={17} /></Button>
        : <Button disabled={!!myTeam || !team.recruiting || !team.openings.length}
          onClick={() => launch({ kind: 'apply', id: team.id })}>
          {team.completed ? t("已成队") : myTeam ? t("你已经在一支队伍里") : !team.recruiting || !team.openings.length ? t("当前暂停申请") : viewer ? t("申请加入") : t("登录后申请")}
        </Button>}
    </div>
  </div>;
}

export function PersonDetail({ person, skin, state, launch, show, go }) {
  const { t } = useLanguage();
  const { viewer, myTeam } = state;
  const canInvite = myTeam && myTeam.captainId === viewer?.id && myTeam.recruiting && myTeam.openings.length > 0;
  const existing = state.connections?.some((request) => ['pending', 'accepted'].includes(request.status) &&
    (request.senderId === person.id || request.recipientId === person.id));
  return <div className="detail person-inspect">
    <div className="mate-card inspect-portrait" aria-hidden="true"><CardFace person={person} skinId={skin}/></div>
    <div className="inspect-copy">
    <p className="detail-meta">{[t(person.school), person.grade, person.major].filter(Boolean).join(' · ')}</p>
    <p>{[person.role, person.track, person.goal, person.collaboration].filter(Boolean).map((value) => t(value)).join(' · ')}</p>
    {person.skills && <p className="detail-skills"><strong>{t("擅长")}</strong>　{person.skills}</p>}
    {person.bio && <p className="long-text">{person.bio}</p>}
    <div className="row form-actions">
      {!!person.hasResume && <ResumeLink userId={person.id} className="btn" />}
      <Button variant="outline" onClick={() => launch({ kind: 'message', id: person.id })}>{t('发私信')}</Button>
      {canInvite && <Button onClick={() => launch({ kind: 'invite', id: person.id })}>{t("邀请入队")}</Button>}
      {existing ? <Button variant="outline" onClick={() => { show(null); go('inbox'); }}>{t("查看交换记录")}</Button> :
        <Button variant={canInvite ? 'outline' : 'primary'} onClick={() => launch({ kind: 'connect', id: person.id })}>{t("申请交换联系方式")}</Button>}
    </div>
    </div>
  </div>;
}

export function ContactExchangeForm({ modes, preferredMode, viewer, onEditProfile, onSend }) {
  const { t, language } = useLanguage();
  const [mode, setMode] = useState(modes.includes(preferredMode) ? preferredMode : modes[0]);
  const missingWechat = exchangeModes[mode].fields.includes('wechat') && !viewer.registration?.wechat;
  return <Form label={t("发送申请")} submitDisabled={missingWechat} onSubmit={onSend}>
    <p className="muted small">{t("对方同意后，双方可在「个人主页 → 申请与通知」看到彼此为本次交换提供的项目。")}</p>
    <Field label={t("交换项目")}><SelectBox name="exchangeMode" value={mode} onChange={(event) => setMode(event.target.value)}>
      {modes.map((value) => <option key={value} value={value}>{t(exchangeModes[value].label)}</option>)}
    </SelectBox></Field>
    {missingWechat && <p className="form-note">{t("请先")}{language === 'en' && ' '}
      <button className="text-link" type="button" onClick={() => onEditProfile(mode)}>{t("填写微信号")}</button>
      {language === 'en' ? '.' : '。'}</p>}
    <Field label={t("介绍一下自己和来意（选填）")}><textarea name="message" rows={4} maxLength={240} /></Field>
  </Form>;
}

export function RequestForm({ kind, team, person, userRole, onSend }) {
  const { t } = useLanguage();
  const invite = kind === 'invite';
  const preferredRole = invite ? person.role : userRole;
  return <Form label={invite ? t("发送邀请") : t("提交申请")} onSubmit={onSend}>
    <Choices label={t("分工")} name="role" values={team.openings}
      value={team.openings.includes(preferredRole) ? preferredRole : team.openings[0]} />
    <Field label={t("留言（选填）")}><textarea name="message" maxLength={240} rows={4}
      placeholder={invite ? t("向对方介绍你的队伍和需要的协作。") : t("介绍你擅长的技能和偏好的协作方式。")} /></Field>
  </Form>;
}
