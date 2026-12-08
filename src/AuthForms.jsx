import { useState } from 'react';
import { api } from './api.js';
import { Field, Form } from './ui.jsx';
import { useLanguage } from './i18n.jsx';

export function StudentAuthForm({ initialMode = 'login', onLogin }) {
  const { t } = useLanguage();
  const [mode, setMode] = useState(initialMode);
  const registering = mode === 'register';

  return <>
    <div className="auth-switcher" aria-label={t("学生账号操作")}>
      {[['login', '学生登录'], ['register', '注册账号']].map(([action, label]) =>
        <button type="button" key={action} aria-pressed={mode === action} onClick={() => setMode(action)}>{t(label)}</button>)}
    </div>
    <p className="muted auth-note">{t("用真实姓名作为账号，学号作为密码。")}</p>
    <Form key={mode} label={registering ? t("立即注册") : t("登录")} onSubmit={async (details) => {
      await api(`/auth/${mode}`, 'POST', details);
      await onLogin(mode);
    }}>
      <Field label={t("真实姓名")}><input name="name" type="text" autoComplete="username" maxLength={64} required /></Field>
      <Field label={t("学号（密码）")}><input name="studentId" type="password" maxLength={32}
        autoComplete={registering ? 'new-password' : 'current-password'} required /></Field>
    </Form>
  </>;
}

export function AdminLoginForm({ enabled, onLogin }) {
  const { t } = useLanguage();
  return <>
    {!enabled && <p className="form-error" role="status">{t("管理员账号尚未配置。")}</p>}
    <Form label={t("登录管理后台")} submitDisabled={!enabled} onSubmit={async (values) => {
      await api('/auth/admin', 'POST', values);
      await onLogin();
    }}>
      <Field label={t("管理员账号")}><input name="username" type="text" autoComplete="username" maxLength={48} required /></Field>
      <Field label={t("管理员密码")}><input name="password" type="password" autoComplete="current-password" maxLength={256} required /></Field>
    </Form>
  </>;
}
