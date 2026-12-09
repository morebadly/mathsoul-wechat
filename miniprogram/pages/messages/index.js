const { request } = require('../../utils/api');

function timestamp(value) {
  const time = new Date(value);
  const pad = (part) => String(part).padStart(2, '0');
  return time.getFullYear() + '-' + pad(time.getMonth() + 1) + '-' + pad(time.getDate()) +
    ' ' + pad(time.getHours()) + ':' + pad(time.getMinutes());
}

Page({
  data: { peerId: 0, peer: null, threads: [], messages: [], loaded: false, error: '', actionError: '',
    hasEarlier: false, loadingHistory: false, draft: '', sending: false, scrollTo: '' },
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
          this.setData({ messages: this.data.messages.concat(messages.map((item) =>
            ({ ...item, mine: item.senderId !== peer.id, time: timestamp(item.createdAt) }))), scrollTo: 'message-' + this.latest });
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
  async earlier() {
    if (!this.data.messages.length || this.data.loadingHistory) return;
    const first = this.data.messages[0].id;
    this.setData({ loadingHistory: true, actionError: '' });
    try {
      const { peer, messages, hasMore } = await request(this.messagePath() + '?before=' + first);
      this.setData({ messages: messages.map((item) => ({ ...item, mine: item.senderId !== peer.id,
        time: timestamp(item.createdAt) })).concat(this.data.messages), hasEarlier: hasMore, scrollTo: 'message-' + first });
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
    this.retry = { body, clientId };
    this.setData({ sending: true, actionError: '' });
    try {
      await request(this.messagePath(), { method: 'POST', data: { body, clientId } });
      this.retry = null;
      if (this.data.draft === draft) this.setData({ draft: '' });
      await this.load();
    } catch (error) { this.setData({ actionError: error.message }); }
    finally { this.setData({ sending: false }); }
  },
});
