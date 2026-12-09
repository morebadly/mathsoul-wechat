const { request } = require('../../utils/api');
const { choose, confirm, formatOptions, report, toast } = require('../../utils/ui');

Page({
  data: { viewer: null, team: null, captain: false, editing: false, code: '', selectedRole: 0,
    roles: [], form: {}, selectors: [], advisorEntries: [], advisorLabels: [], advisorIndex: 0,
    recruiting: true, error: '', busy: false, exchangeBusy: false, exchangeModes: {} },
  onLoad(options) { this.setData({ code: options.code || '' }); },
  async onShow() {
    try {
      const [state, options] = await Promise.all([request('/state'), request('/app-options')]);
      const team = state.myTeam;
      const profile = state.viewer?.profile;
      const ownRole = team?.members.find((member) => member.userId === state.viewer.id)?.role ?? profile?.role;
      const form = { role: options.roles.includes(ownRole) ? ownRole : options.roles[0],
        track: team?.track ?? profile?.track ?? '均可', goal: team?.goal ?? profile?.goal ?? '',
        collaboration: team?.collaboration ?? profile?.collaboration ?? '', school: team?.school || options.school,
        name: team?.name || '', description: team?.description || '' };
      const selectors = formatOptions(options, true).filter((choice) => choice.key !== 'gender')
        .map((choice) => ({ ...choice, selected: Math.max(0, choice.values.indexOf(form[choice.key])) }));
      const advisorEntries = [null, { kind: 'custom' }].concat(state.advisors.map(({ id, name }) =>
        ({ id, name, kind: 'directory' })));
      const advisorLabels = ['暂不选择', '自行填写'].concat(state.advisors.map(({ name, department }) =>
        [name, department].filter(Boolean).join(' · ')));
      const advisorIndex = team?.advisor?.kind === 'custom' ? 1 :
        Math.max(0, advisorEntries.findIndex((entry) => entry?.id && entry.id === team?.advisor?.id));
      this.setData({ team, viewer: state.viewer, captain: team?.captainId === state.viewer?.id && Boolean(team),
        roles: options.roles, selectedRole: options.roles.indexOf(form.role), form, selectors,
        advisorEntries, advisorLabels, advisorIndex, recruiting: team?.recruiting ?? true,
        exchangeModes: options.exchangeModes, error: '' });
    } catch (error) { this.setData({ error: error.message }); }
  },
  profile() { wx.switchTab({ url: '/pages/profile/index' }); },
  advisor() { wx.navigateTo({ url: '/pages/advisors/index' }); },
  inbox() { wx.navigateTo({ url: '/pages/inbox/index' }); },
  message({ currentTarget }) { wx.navigateTo({ url: '/pages/messages/index?peer=' + currentTarget.dataset.id }); },
  edit() { this.setData({ editing: !this.data.editing }); },
  recruitment({ detail }) { this.setData({ recruiting: detail.value }); },
  selectRole({ detail }) { this.setData({ selectedRole: Number(detail.value) }); },
  selectAdvisor({ detail }) { this.setData({ advisorIndex: Number(detail.value) }); },
  changeCode({ detail }) { this.setData({ code: detail.value }); },
  pick({ currentTarget, detail }) {
    const index = Number(currentTarget.dataset.index);
    const choice = this.data.selectors[index];
    const selected = Number(detail.value);
    this.setData({ ['selectors[' + index + '].selected']: selected, ['form.' + choice.key]: choice.values[selected] });
  },
  async run(path, method, data, message) {
    if (this.data.busy) return;
    this.setData({ busy: true, error: '' });
    try {
      await request(path, { method, data });
      toast(message);
      this.setData({ editing: false });
      await this.onShow();
    } catch (error) { this.setData({ error: error.message }); report(error); }
    finally { this.setData({ busy: false }); }
  },
  save({ detail }) {
    const { team, advisorEntries, advisorIndex } = this.data;
    const { advisorName, advisorContact, advisorDepartment, advisorTitle, advisorFocus, ...values } = detail.value;
    const selection = advisorEntries[advisorIndex];
    if (selection?.kind === 'custom' && !advisorName?.trim()) return toast('请输入导师姓名。');
    const advisor = selection?.kind === 'custom' ? { kind: 'custom', name: advisorName, contact: advisorContact,
      department: advisorDepartment, title: advisorTitle, focus: advisorFocus } :
      selection ? { kind: 'directory', id: selection.id } : null;
    return this.run(team ? '/teams/' + team.id : '/teams', team ? 'PUT' : 'POST',
      { ...this.data.form, ...values, recruiting: this.data.recruiting, advisor }, team ? '队伍已更新' : '队伍已创建');
  },
  join() {
    if (!this.data.code.trim()) return toast('请输入邀请码。');
    return this.run('/teams/join', 'POST', { code: this.data.code.trim(),
      role: this.data.roles[this.data.selectedRole] }, '已加入队伍');
  },
  copyCode() { if (this.data.team?.inviteCode) wx.setClipboardData({ data: this.data.team.inviteCode }); },
  copyContact({ currentTarget }) { wx.setClipboardData({ data: currentTarget.dataset.value }); },
  async exchangeContact({ currentTarget }) {
    if (this.data.exchangeBusy) return;
    const { team, exchangeModes } = this.data;
    const teammate = team?.members.find(({ userId }) => userId === Number(currentTarget.dataset.id));
    const modes = teammate?.contactExchange?.modes;
    if (!modes?.length) return;
    this.setData({ exchangeBusy: true, error: '' });
    try {
      const index = await choose(modes.map((mode) => exchangeModes[mode].label));
      if (index == null) return;
      const mode = modes[index];
      const label = exchangeModes[mode].label;
      if (!await confirm('申请交换' + label, '对方同意后，你和' + teammate.name + '可以查看彼此的' + label + '。')) return;
      await request('/people/' + teammate.userId + '/connect', { method: 'POST', data: { exchangeMode: mode } });
      await this.onShow();
      toast('交换申请已发送');
    } catch (error) { this.setData({ error: error.message }); report(error); }
    finally { this.setData({ exchangeBusy: false }); }
  },
  async transfer({ currentTarget }) {
    const { id, name } = currentTarget.dataset;
    if (!await confirm('转让队长', '将队长权限转给 ' + name + '？转让后你仍是队员。')) return;
    return this.run('/teams/' + this.data.team.id + '/captain', 'PUT', { memberId: Number(id) }, '队长已转让');
  },
  async changeRole({ currentTarget }) {
    const { team, roles } = this.data;
    const member = team.members.find((entry) => entry.userId === Number(currentTarget.dataset.id));
    if (!member) return;
    const index = await choose(roles);
    if (index == null || roles[index] === member.role) return;
    const role = roles[index];
    const occupant = team.members.find((entry) => entry.role === role);
    if (occupant && !await confirm('交换分工', '将和 ' + occupant.name + ' 交换分工。')) return;
    return this.run('/teams/' + team.id + '/members/' + member.userId + '/role', 'PUT',
      { role, previousRole: member.role, expectedOccupantId: occupant?.userId ?? null }, '分工已更新');
  },
  async remove({ currentTarget }) {
    if (!await confirm('移出队员', '确认将 ' + currentTarget.dataset.name + ' 移出队伍？')) return;
    return this.run('/teams/' + this.data.team.id + '/members/' + currentTarget.dataset.id, 'DELETE', undefined, '队员已移出');
  },
  async endTeam() {
    const captain = this.data.captain;
    const title = captain ? '解散队伍' : '退出队伍';
    if (!await confirm(title, '确认' + title + '？')) return;
    return this.run('/teams/' + this.data.team.id + (captain ? '/disband' : '/leave'), 'POST', undefined, '已' + title);
  },
});
