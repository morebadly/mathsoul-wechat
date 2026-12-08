const { request } = require('../../utils/api');
const { report } = require('../../utils/ui');

Page({
  data: { viewer: null, total: 0, cards: [], error: '' },
  async onShow() {
    try {
      const state = await request('/state');
      this.setData({ viewer: state.viewer, total: state.people.length, error: '',
        cards: state.viewer ? this.data.cards : [] });
    } catch (error) {
      this.setData({ error: error.message });
    }
  },
  async draw() {
    try {
      const state = await request('/state');
      if (!state.viewer || !state.viewer.profile) return this.goProfile();
      const pool = state.people.slice();
      if (pool.length < 3) return report(new Error('卡池还未集齐三位队友。'));
      const cards = Array.from({ length: 3 }, () => ({
        ...pool.splice(Math.floor(Math.random() * pool.length), 1)[0], flipped: false,
      }));
      this.setData({ cards, total: state.people.length, error: '' });
    } catch (error) { report(error); }
  },
  flip({ currentTarget }) {
    const { index } = currentTarget.dataset;
    if (this.data.cards[index].flipped) {
      wx.showModal({ title: this.data.cards[index].name,
        content: '在组队大厅按姓名搜索，可以查看名片、邀请入队或申请交换联系方式。',
        confirmText: '去大厅', success: ({ confirm }) => { if (confirm) this.goLobby(); } });
    } else this.setData({ ['cards[' + index + '].flipped']: true });
  },
  goProfile() { wx.switchTab({ url: '/pages/profile/index' }); },
  goLobby() { wx.switchTab({ url: '/pages/lobby/index' }); },
  goChances() { wx.switchTab({ url: '/pages/opportunities/index' }); },
});
