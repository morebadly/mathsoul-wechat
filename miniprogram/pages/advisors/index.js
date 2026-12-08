const { request } = require('../../utils/api');
const { report, toast } = require('../../utils/ui');

Page({
  data: { advisors: [], team: null, captain: false, viewer: null, error: '' },
  async onShow() {
    try {
      const state = await request('/state');
      this.setData({ advisors: state.advisors, viewer: state.viewer, team: state.myTeam, error: '',
        captain: Boolean(state.myTeam && state.myTeam.captainId === state.viewer.id) });
    } catch (error) { this.setData({ error: error.message }); }
  },
  async choose({ currentTarget }) {
    if (!this.data.captain) return;
    try {
      await request('/teams/' + this.data.team.id + '/advisor', { method: 'PUT', data: { id: currentTarget.dataset.id } });
      toast('已设置导师');
      await this.onShow();
    } catch (error) { report(error); }
  },
});
