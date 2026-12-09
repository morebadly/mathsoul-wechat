const { request } = require('../../utils/api');
const { report, toast } = require('../../utils/ui');
const labels = { pending: '待处理', accepted: '已同意', declined: '已婉拒', withdrawn: '已撤回', closed: '已失效' };
const modes = { phone: '手机号码', wechat: '微信号', both: '手机号码和微信号' };

Page({
  data: { entries: [], error: '' },
  async onShow() {
    try {
      const state = await request('/state');
      const requests = state.requests.map((entry) => ({
        ...entry, key: 'team:' + entry.id, endpoint: '/requests/', label: entry.asCaptain ? entry.personName : entry.teamName,
        caption: entry.kind === 'application' ? '入队申请' : '入队邀请',
        incoming: (entry.kind === 'application') === Boolean(entry.asCaptain),
      }));
      const contacts = state.connections.map((entry) => ({
        ...entry, key: 'contact:' + entry.id, endpoint: '/connections/', label: entry.name,
        caption: '交换' + (modes[entry.exchangeMode] || '联系方式'), incoming: entry.recipientId === state.viewer?.id,
      }));
      this.setData({ entries: requests.concat(contacts).map((entry) => ({ ...entry, statusLabel: labels[entry.status] })), error: '' });
    } catch (error) { this.setData({ error: error.message }); }
  },
  async resolve({ currentTarget }) {
    const { key, action } = currentTarget.dataset;
    const entry = this.data.entries.find((item) => item.key === key);
    if (!entry) return;
    try {
      await request(entry.endpoint + entry.id, { method: 'POST', data: { action } });
      toast('已更新');
      await this.onShow();
    } catch (error) { this.setData({ error: error.message }); report(error); }
  },
  copy({ currentTarget }) { wx.setClipboardData({ data: currentTarget.dataset.value }); },
});
