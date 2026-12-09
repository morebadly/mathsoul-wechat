const { request } = require('../../utils/api');

function timestamp(value) {
  const time = new Date(value);
  const pad = (part) => String(part).padStart(2, '0');
  return time.getFullYear() + '-' + pad(time.getMonth() + 1) + '-' + pad(time.getDate()) +
    ' ' + pad(time.getHours()) + ':' + pad(time.getMinutes());
}

function mergeMessages(current, incoming) {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return Array.from(byId.values()).sort((first, second) => first.id - second.id);
}

Page({
  data: { peerId: 0, peer: null, threads: [], messages: [], loaded: false, error: '', actionError: '',
    hasEarlier: false, loadingHistory: false, draft: '', outgoing: [], keyboardHeight: 0, scrollTo: '' },
  onLoad({ peer }) {
    const id = Number(peer);
    this.setData({ peerId: Number.isSafeInteger(id) && id > 0 ? id : 0 });
    this.latest = 0;
    this.marked = 0;
    this.outbox = new Map();
  },
  onShow() {
    this.generation = (this.generation || 0) + 1;
    this.visible = true;
    return this.load();
  },
  onHide() {
    this.visible = false;
    clearTimeout(this.timer);
  },
  onUnload() { this.onHide(); this.unloaded = true; },
  messagePath() { return '/messages/' + this.data.peerId; },
  async load() {
    const generation = this.generation;
    if (!this.visible || this.loading === generation) return;
    clearTimeout(this.timer);
    this.loading = generation;
    const active = () => this.visible && this.generation === generation;
    try {
      if (this.data.peerId) {
        const path = this.messagePath();
        const { peer, viewerId, messages, hasMore } = await request(path + (this.latest ? '?after=' + this.latest : ''));
        if (!active()) return;
        this.viewerId = viewerId;
        if (!this.latest) this.setData({ hasEarlier: hasMore });
        if (messages.length) {
          this.latest = messages[messages.length - 1].id;
          const incoming = messages.map((item) => ({ ...item, mine: item.senderId !== peer.id, time: timestamp(item.createdAt) }));
          for (const { clientId } of incoming) {
            if (clientId) this.outbox.delete(clientId);
          }
          this.refreshOutbox({ messages: mergeMessages(this.data.messages, incoming), scrollTo: 'message-end' });
        }
        this.setData({ peer });
        if (this.marked < this.latest) {
          await request(path + '/read', { method: 'POST', data: { through: this.latest } });
          if (active()) this.marked = this.latest;
        }
      } else {
        const { threads } = await request('/messages');
        if (!active()) return;
        this.setData({ threads: threads.map((thread) => ({ ...thread, time: timestamp(thread.createdAt) })) });
      }
      if (active()) this.setData({ loaded: true, error: '' });
    } catch (error) {
      if (active()) this.setData({ error: error.message, loaded: true });
    } finally {
      if (this.loading === generation) this.loading = null;
      if (active()) this.timer = setTimeout(() => this.load(), this.data.peerId ? 3500 : 7000);
    }
  },
  open({ currentTarget }) { wx.navigateTo({ url: '/pages/messages/index?peer=' + currentTarget.dataset.id }); },
  profile() { wx.switchTab({ url: '/pages/profile/index' }); },
  edit({ detail }) { this.setData({ draft: detail.value }); },
  keyboard({ detail }) {
    const height = Math.max(0, Number(detail.height) || 0);
    if (height !== this.data.keyboardHeight) this.setData({ keyboardHeight: height, scrollTo: 'message-end' });
  },
  refreshOutbox(changes = {}) {
    if (!this.unloaded) this.setData({ ...changes, outgoing: Array.from(this.outbox.values()) });
  },
  async earlier() {
    if (!this.data.messages.length || this.data.loadingHistory) return;
    const first = this.data.messages[0].id;
    this.setData({ loadingHistory: true, actionError: '' });
    try {
      const { peer, messages, hasMore } = await request(this.messagePath() + '?before=' + first);
      const earlier = messages.map((item) => ({ ...item, mine: item.senderId !== peer.id, time: timestamp(item.createdAt) }));
      this.setData({ messages: mergeMessages(this.data.messages, earlier), hasEarlier: hasMore, scrollTo: 'message-' + first });
    } catch (error) { this.setData({ actionError: error.message }); }
    finally { this.setData({ loadingHistory: false }); }
  },
  async sendQueued() {
    if (this.draining) return;
    this.draining = true;
    try {
      let message;
      while ((message = Array.from(this.outbox.values()).find(({ status }) => status === 'queued'))) {
        const { clientId, body, viewerId } = message;
        this.outbox.set(clientId, { ...message, status: 'sending' });
        this.refreshOutbox();
        try {
          const { id, createdAt } = await request(this.messagePath(), {
            method: 'POST', data: { body, clientId, viewerId },
          });
          const saved = { id, body, clientId, mine: true, time: timestamp(createdAt ?? Date.now()) };
          this.outbox.delete(clientId);
          const newest = Array.from(this.outbox.keys()).pop();
          this.refreshOutbox({ messages: mergeMessages(this.data.messages, [saved]),
            scrollTo: newest ? 'outgoing-' + newest : 'message-' + id });
        } catch (error) {
          if (this.outbox.has(clientId)) this.outbox.set(clientId, { ...message, status: 'failed', error: error.message });
          this.refreshOutbox();
        }
      }
    } finally { this.draining = false; }
  },
  retryMessage({ currentTarget }) {
    const { id } = currentTarget.dataset;
    const message = this.outbox.get(id);
    if (message?.status !== 'failed') return;
    this.outbox.delete(id);
    this.outbox.set(id, { ...message, status: 'queued', error: '' });
    this.refreshOutbox();
    return this.sendQueued();
  },
  send(event) {
    const { draft, peer } = this.data;
    const confirmed = event?.detail?.value;
    const body = (typeof confirmed === 'string' ? confirmed : draft).trim();
    if (!body || !peer) return;
    const clientId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    this.outbox.set(clientId, { body, clientId, viewerId: this.viewerId, status: 'queued' });
    this.refreshOutbox({ draft: '', scrollTo: 'outgoing-' + clientId });
    return this.sendQueued();
  },
});
