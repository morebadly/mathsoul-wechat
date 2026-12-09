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
    hasEarlier: false, loadingHistory: false, draft: '', sending: false, pendingMessage: null, scrollTo: '' },
  onLoad({ peer }) {
    const id = Number(peer);
    this.setData({ peerId: Number.isSafeInteger(id) && id > 0 ? id : 0 });
    this.latest = 0;
    this.marked = 0;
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
  onUnload() { this.onHide(); },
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
        const { peer, messages, hasMore } = await request(path + (this.latest ? '?after=' + this.latest : ''));
        if (!active()) return;
        if (!this.latest) this.setData({ hasEarlier: hasMore });
        if (messages.length) {
          this.latest = messages[messages.length - 1].id;
          const incoming = messages.map((item) => ({ ...item, mine: item.senderId !== peer.id, time: timestamp(item.createdAt) }));
          const changes = { messages: mergeMessages(this.data.messages, incoming), scrollTo: 'message-' + this.latest };
          const attempt = this.retry;
          if (attempt && incoming.some((item) => item.clientId === attempt.clientId)) this.confirmDelivery(attempt, changes);
          else this.setData(changes);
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
  confirmDelivery(attempt, changes) {
    if (this.retry !== attempt) {
      this.setData(changes);
      return;
    }
    this.retry = null;
    this.setData({ ...changes, pendingMessage: null,
      draft: this.data.draft === attempt.draft ? '' : this.data.draft, actionError: '' });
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
  async send(event) {
    const { draft, sending, peer } = this.data;
    const confirmed = event?.detail?.value;
    const body = (typeof confirmed === 'string' ? confirmed : draft).trim();
    if (sending || !body || !peer) return;
    const clientId = this.retry?.body === body ? this.retry.clientId :
      Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    const attempt = { body, clientId, draft };
    this.retry = attempt;
    this.setData({ sending: true, actionError: '', pendingMessage: { body }, scrollTo: 'pending-message' });
    try {
      const { id, createdAt } = await request(this.messagePath(), { method: 'POST', data: { body, clientId } });
      const message = { id, body, clientId, mine: true, time: timestamp(createdAt ?? Date.now()) };
      this.confirmDelivery(attempt, { messages: mergeMessages(this.data.messages, [message]), scrollTo: 'message-' + id });
    } catch (error) {
      if (this.retry === attempt) this.setData({ pendingMessage: null, actionError: error.message });
    }
    finally { this.setData({ sending: false }); }
  },
});
