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
  const [outgoing, setOutgoing] = useState([]);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const reload = useRef(null);
  const history = useRef(null);
  const screen = useRef(null);
  const composer = useRef(null);
  const scroll = useRef(null);
  const outbox = useRef(new Map());
  const draining = useRef(false);
  const hasProfile = Boolean(viewer?.profile);
  const path = peerId ? '/messages/' + peerId : '/messages';
  const date = new Intl.DateTimeFormat(language === 'en' ? 'en' : 'zh-CN', { dateStyle: 'short', timeStyle: 'short' });
  const timeline = messages.concat(outgoing);

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const page = screen.current;
    if (!peerId || !visible || !viewport || !page) return undefined;
    const narrow = window.matchMedia('(max-width: 720px)');
    function fitViewport() {
      if (!narrow.matches || viewport.scale !== 1) {
        page.style.removeProperty('--chat-height');
        page.style.removeProperty('--chat-top');
        return;
      }
      const area = history.current;
      const nearBottom = area && area.scrollHeight - area.scrollTop - area.clientHeight < 80;
      page.style.setProperty('--chat-height', `${viewport.height}px`);
      page.style.setProperty('--chat-top', `${viewport.offsetTop}px`);
      if (nearBottom) area.scrollTop = area.scrollHeight;
    }
    fitViewport();
    viewport.addEventListener('resize', fitViewport);
    viewport.addEventListener('scroll', fitViewport);
    narrow.addEventListener('change', fitViewport);
    return () => {
      viewport.removeEventListener('resize', fitViewport);
      viewport.removeEventListener('scroll', fitViewport);
      narrow.removeEventListener('change', fitViewport);
    };
  }, [peerId, visible]);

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
            let confirmed = false;
            for (const { clientId } of data.messages) {
              if (clientId && outbox.current.delete(clientId)) confirmed = true;
            }
            if (confirmed) setOutgoing([...outbox.current.values()]);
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
  }, [messages, outgoing]);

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

  async function sendQueued() {
    if (draining.current) return;
    draining.current = true;
    try {
      let message;
      while ((message = [...outbox.current.values()].find(({ status }) => status === 'queued'))) {
        const { clientId, body, senderId } = message;
        outbox.current.set(clientId, { ...message, status: 'sending' });
        setOutgoing([...outbox.current.values()]);
        try {
          const { id, createdAt } = await api(path, 'POST', { body, clientId, viewerId: senderId });
          setMessages((current) => mergeMessages(current, [{ id, createdAt: createdAt ?? Date.now(), senderId, body, clientId }]));
          outbox.current.delete(clientId);
        } catch (failure) {
          if (outbox.current.has(clientId)) outbox.current.set(clientId, { ...message, status: 'failed', error: failure.message });
        }
        setOutgoing([...outbox.current.values()]);
      }
    } finally { draining.current = false; }
  }

  function retryMessage(clientId) {
    const message = outbox.current.get(clientId);
    if (message?.status !== 'failed') return;
    outbox.current.delete(clientId);
    outbox.current.set(clientId, { ...message, status: 'queued', error: '' });
    setOutgoing([...outbox.current.values()]);
    void sendQueued();
  }

  function send(event) {
    event.preventDefault();
    const body = draft.trim();
    if (!peer || !body) return;
    const clientId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    scroll.current = { bottom: true };
    outbox.current.set(clientId, { body, clientId, senderId: viewer.id, status: 'queued' });
    setOutgoing([...outbox.current.values()]);
    setDraft('');
    composer.current?.focus({ preventScroll: true });
    void sendQueued();
  }

  function composeKeyDown(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat) event.currentTarget.form?.requestSubmit();
  }

  return <section className={`messages-page${peerId ? ' messages-page--thread' : ''}`} ref={screen}>
    <header className="page-mast"><div>
      {peerId && <a className="messages-back" href={back?.href ?? '#/messages'}
        onClick={(event) => followLink(event, back?.action)}>
        <ArrowLeft size={20} aria-hidden="true" /><span>{t(back ? '返回上一步' : '返回私信列表')}</span>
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
              {message.status === 'failed' ? <div className="message-failed">
                <small role="status">{feedback(message.error)}</small>
                <button type="button" onClick={() => retryMessage(message.clientId)}>{t('重试发送')}</button>
              </div> : message.status ? <small className="muted" role="status">
                {t(message.status === 'queued' ? '等待发送' : '发送中…')}
              </small> : <time dateTime={new Date(message.createdAt).toISOString()}>{date.format(message.createdAt)}</time>}
            </article>)}
          </div>
          {actionError && <p className="form-error" role="alert">{feedback(actionError)}</p>}
          <form className="messages-compose" onSubmit={send}>
            <textarea ref={composer} rows={3} value={draft} maxLength={1000} aria-label={t('私信内容')} enterKeyHint="send"
              placeholder={t('Enter 发送，Shift+Enter 换行')} onKeyDown={composeKeyDown}
              onChange={(event) => setDraft(event.target.value)} />
            <Button className="message-send" type="submit" disabled={!draft.trim()}
              onMouseDown={(event) => { if (document.activeElement === composer.current) event.preventDefault(); }}>
              <Send size={16} aria-hidden="true" /><span>{t('发送私信')}</span>
            </Button>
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
