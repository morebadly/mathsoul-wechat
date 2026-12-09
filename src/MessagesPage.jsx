import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Send } from 'lucide-react';
import { api } from './api.js';
import { useLanguage } from './i18n.jsx';
import { Button, Empty } from './ui.jsx';
import './messages.css';

function mergeMessages(current, incoming) {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((first, second) => first.id - second.id);
}

function followLink(event, action) {
  if (!action || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  action();
}

export function MessagesPage({ viewer, peerId, visible, back, onOpen, onLogin, onProfile, onUnread }) {
  const { t, feedback, language } = useLanguage();
  const [threads, setThreads] = useState(null);
  const [peer, setPeer] = useState(null);
  const [messages, setMessages] = useState([]);
  const [pendingMessage, setPendingMessage] = useState(null);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const reload = useRef(null);
  const history = useRef(null);
  const scroll = useRef(null);
  const retry = useRef(null);
  const hasProfile = Boolean(viewer?.profile);
  const path = peerId ? '/messages/' + peerId : '/messages';
  const date = new Intl.DateTimeFormat(language === 'en' ? 'en' : 'zh-CN', { dateStyle: 'short', timeStyle: 'short' });
  const timeline = pendingMessage ? messages.concat(pendingMessage) : messages;

  function confirmDelivery(attempt) {
    if (retry.current !== attempt) return;
    retry.current = null;
    setPendingMessage(null);
    setDraft((current) => current === attempt.draft ? '' : current);
    setActionError('');
  }

  useEffect(() => {
    if (!hasProfile || !visible) return undefined;
    let active = true;
    let loading = false;
    let timer;
    let latest = 0;
    let marked = 0;
    async function load() {
      if (!active || loading) return;
      clearTimeout(timer);
      if (document.hidden) {
        timer = setTimeout(load, 3500);
        return;
      }
      loading = true;
      try {
        const data = await api(path + (latest ? '?after=' + latest : ''));
        if (!active) return;
        if (peerId) {
          setPeer(data.peer);
          if (!latest) setHasEarlier(data.hasMore);
          if (data.messages.length) {
            const area = history.current;
            if (!latest || (area && area.scrollHeight - area.scrollTop - area.clientHeight < 80)) {
              scroll.current = { bottom: true };
            }
            latest = data.messages.at(-1).id;
            setMessages((current) => mergeMessages(current, data.messages));
            const attempt = retry.current;
            if (attempt && data.messages.some((message) => message.clientId === attempt.clientId)) confirmDelivery(attempt);
          }
          if (marked < latest && !document.hidden) {
            const { unreadMessages } = await api(path + '/read', 'POST', { through: latest });
            marked = latest;
            if (active) onUnread(unreadMessages);
          }
        } else setThreads(data.threads);
        if (active) setError('');
      } catch (failure) {
        if (active) setError(failure.message);
      } finally {
        loading = false;
        if (active) timer = setTimeout(load, peerId ? 3500 : 7000);
      }
    }
    reload.current = load;
    document.addEventListener('visibilitychange', load);
    load();
    return () => {
      active = false;
      reload.current = null;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [hasProfile, onUnread, path, peerId, visible]);

  useLayoutEffect(() => {
    const area = history.current;
    if (!area || !scroll.current) return;
    const { bottom, height, top } = scroll.current;
    area.scrollTop = bottom ? area.scrollHeight : top + area.scrollHeight - height;
    scroll.current = null;
  }, [messages, pendingMessage]);

  async function loadEarlier() {
    if (loadingHistory || !messages.length) return;
    setLoadingHistory(true);
    setActionError('');
    try {
      const data = await api(path + '?before=' + messages[0].id);
      if (history.current) scroll.current = { height: history.current.scrollHeight, top: history.current.scrollTop };
      setMessages((current) => mergeMessages(current, data.messages));
      setHasEarlier(data.hasMore);
    } catch (failure) { setActionError(failure.message); }
    finally { setLoadingHistory(false); }
  }

  async function send(event) {
    event.preventDefault();
    const body = draft.trim();
    if (!peer || sending || !body) return;
    const clientId = retry.current?.body === body ? retry.current.clientId :
      Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    const attempt = { body, clientId, draft };
    retry.current = attempt;
    scroll.current = { bottom: true };
    setPendingMessage({ body, clientId, senderId: viewer.id, pending: true });
    setSending(true);
    setActionError('');
    try {
      const { id, createdAt } = await api(path, 'POST', { body, clientId });
      setMessages((current) => mergeMessages(current, [{ id, createdAt: createdAt ?? Date.now(), senderId: viewer.id, body, clientId }]));
      confirmDelivery(attempt);
    } catch (failure) {
      if (retry.current === attempt) {
        setPendingMessage(null);
        setActionError(failure.message);
      }
    }
    finally { setSending(false); }
  }

  function composeKeyDown(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat) event.currentTarget.form?.requestSubmit();
  }

  return <section className="messages-page">
    <header className="page-mast"><div>
      {peerId && <a className="messages-back" href={back?.href ?? '#/messages'}
        onClick={(event) => followLink(event, back?.action)}>
        <ArrowLeft size={16} />{t(back ? '返回上一步' : '返回私信列表')}
      </a>}
      <h1>{peer?.name ?? t('私信')}</h1>
    </div></header>
    {!viewer ? <Empty title={t('登录后查看私信')} action={<Button onClick={onLogin}>{t('登录')}</Button>} /> :
      !hasProfile ? <Empty title={t('填写报名资料后即可使用私信')} action={<Button onClick={onProfile}>{t('填写我的资料')}</Button>} /> :
      <>
        {error && <div className="row"><p className="form-error" role="alert">{feedback(error)}</p>
          <Button variant="outline" className="sm" onClick={() => reload.current?.()}>{t('重试')}</Button>
        </div>}
        {peerId ? peer ? <div className="card messages-thread">
          <div className="messages-history" ref={history} role="log" aria-label={t('聊天记录')} tabIndex={0}>
            {hasEarlier && <Button variant="outline" className="sm messages-older" onClick={loadEarlier}
              disabled={loadingHistory}>{t('加载更早的消息')}</Button>}
            {!timeline.length && <p className="muted messages-empty">{t('还没有消息，发条私信打个招呼吧。')}</p>}
            {timeline.map((message) => <article key={message.clientId ?? message.id}
              className={`message-row ${message.senderId === viewer.id ? 'message-row--mine' : ''}`}>
              <p>{message.body}</p>
              {message.pending ? <small className="muted" role="status">{t('发送中…')}</small> :
                <time dateTime={new Date(message.createdAt).toISOString()}>{date.format(message.createdAt)}</time>}
            </article>)}
          </div>
          {actionError && <p className="form-error" role="alert">{feedback(actionError)}</p>}
          <form className="messages-compose" onSubmit={send}>
            <textarea rows={3} value={draft} maxLength={1000} aria-label={t('私信内容')} enterKeyHint="send"
              placeholder={t('Enter 发送，Shift+Enter 换行')} onKeyDown={composeKeyDown}
              onChange={(event) => setDraft(event.target.value)} />
            <Button type="submit" disabled={sending || !draft.trim()}><Send size={16} />{t('发送私信')}</Button>
          </form>
        </div> : !error && <p className="loading" role="status">{t('正在加载私信…')}</p> :
          threads?.length ? <ul className="list card messages-list">
            {threads.map((thread) => <li key={thread.id}>
              <a href={`#/messages/${thread.id}`} data-message-peer={thread.id}
                onClick={(event) => followLink(event, () => onOpen(thread.id))}>
                <div className="row"><strong>{thread.name}</strong>
                  {thread.unread > 0 && <span className="pill">{t('{count} 条未读', { count: thread.unread })}</span>}
                </div>
                <time dateTime={new Date(thread.createdAt).toISOString()}>{date.format(thread.createdAt)}</time>
                <p>{thread.preview}</p>
              </a>
            </li>)}
          </ul> : threads ? <Empty title={t('暂无私信')} action={<a className="btn ghost" href="#/lobby">{t('浏览队友名册')}</a>} /> :
            !error && <p className="loading" role="status">{t('正在加载私信…')}</p>}
      </>}
  </section>;
}
