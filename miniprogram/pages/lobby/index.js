const { request, openResume } = require('../../utils/api');
const { choose, report, toast } = require('../../utils/ui');
const perPage = 6;

Page({
  data: { viewer: null, myTeam: null, tab: 'people', query: '', roleIndex: 0, statusIndex: 0,
    roles: ['全部分工'], statuses: ['全部状态', '正在招募', '已成队'], page: 1, pages: 1, entries: [], error: '' },
  async onShow() {
    try {
      const [state, options] = await Promise.all([request('/state'), request('/app-options')]);
      this.state = state;
      this.setData({ viewer: state.viewer, myTeam: state.myTeam, roles: ['全部分工'].concat(options.roles), error: '' });
      this.filter();
    } catch (error) { this.setData({ error: error.message }); }
  },
  filter(reset = false) {
    const { tab, query, roleIndex, statusIndex, roles, page } = this.data;
    const needle = query.trim().toLowerCase();
    const role = roles[roleIndex];
    const candidates = (this.state?.[tab] || []).filter((item) => {
      const haystack = (tab === 'people' ? [item.name, item.major, item.school, item.skills] :
        [item.name, item.school, item.description, ...item.members.map((member) => member.name)])
        .filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(needle)) return false;
      if (tab === 'people') return !roleIndex || item.role === role;
      const statusMatches = !statusIndex || (statusIndex === 1 ? item.recruiting && !item.completed : item.completed);
      return statusMatches && (!roleIndex || (item.recruiting && item.openings.includes(role)));
    });
    const pages = Math.max(1, Math.ceil(candidates.length / perPage));
    const current = reset ? 1 : Math.min(page, pages);
    this.setData({ page: current, pages, entries: candidates.slice((current - 1) * perPage, current * perPage) });
  },
  changeTab({ currentTarget }) { this.setData({ tab: currentTarget.dataset.tab, roleIndex: 0, statusIndex: 0 }); this.filter(true); },
  search({ detail }) { this.setData({ query: detail.value }); this.filter(true); },
  changeRole({ detail }) { this.setData({ roleIndex: Number(detail.value) }); this.filter(true); },
  changeStatus({ detail }) {
    const statusIndex = Number(detail.value);
    this.setData({ statusIndex, roleIndex: statusIndex === 2 ? 0 : this.data.roleIndex });
    this.filter(true);
  },
  turn({ currentTarget }) {
    this.setData({ page: this.data.page + Number(currentTarget.dataset.step) });
    this.filter();
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },
  async apply({ currentTarget }) {
    const team = this.data.entries.find(({ id }) => id === Number(currentTarget.dataset.id));
    if (!team) return;
    const index = await choose(team.openings);
    if (index == null) return;
    try {
      await request('/requests', { method: 'POST', data: { kind: 'application', teamId: team.id, role: team.openings[index] } });
      toast('申请已提交');
    } catch (error) { report(error); }
  },
  async invite({ currentTarget }) {
    const team = this.data.myTeam;
    if (!team) return;
    const index = await choose(team.openings);
    if (index == null) return;
    try {
      await request('/requests', { method: 'POST', data: { kind: 'invitation', teamId: team.id,
        userId: Number(currentTarget.dataset.id), role: team.openings[index] } });
      toast('邀请已发送');
    } catch (error) { report(error); }
  },
  async connect({ currentTarget }) {
    const modes = ['phone', 'wechat', 'both'];
    const index = await choose(['交换手机号码', '交换微信号', '交换两项']);
    if (index == null) return;
    try {
      await request('/people/' + currentTarget.dataset.id + '/connect',
        { method: 'POST', data: { exchangeMode: modes[index] } });
      toast('交换申请已发送');
    } catch (error) { report(error); }
  },
  resume({ currentTarget }) { openResume(currentTarget.dataset.id).catch(report); },
  message({ currentTarget }) { wx.navigateTo({ url: '/pages/messages/index?peer=' + currentTarget.dataset.id }); },
  profile() { wx.switchTab({ url: '/pages/profile/index' }); },
  advisors() { wx.navigateTo({ url: '/pages/advisors/index' }); },
});
