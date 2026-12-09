const { request, signIn, signOut, openResume } = require('../../utils/api');
const { confirm, formatOptions, report, toast } = require('../../utils/ui');

Page({
  data: { viewer: null, myTeam: null, registering: false, form: {}, options: [], school: '', error: '', busy: false, unreadMessages: 0 },
  async onShow() {
    try {
      const [state, options] = await Promise.all([request('/state'), request('/app-options')]);
      const viewer = state.viewer;
      const form = { name: viewer?.username || '', track: '均可', ...viewer?.profile,
        ...viewer?.registration, visible: Boolean(viewer?.profile?.visible ?? true) };
      const choices = formatOptions(options, true).map((choice) => ({
        ...choice, selected: Math.max(0, choice.values.indexOf(form[choice.key])),
      }));
      this.setData({ viewer, myTeam: state.myTeam, school: options.school, form, options: choices, error: '',
        unreadMessages: state.unreadMessages || 0 });
    } catch (error) { this.setData({ error: error.message }); }
  },
  toggleAuth() { this.setData({ registering: !this.data.registering, error: '' }); },
  async login({ detail }) {
    if (this.data.busy) return;
    const { name, studentId } = detail.value;
    if (!name.trim() || !studentId.trim()) return toast('请输入姓名与学号。');
    this.setData({ busy: true, error: '' });
    try {
      await signIn(this.data.registering ? 'register' : 'login', { name: name.trim(), studentId: studentId.trim() });
      await this.onShow();
    } catch (error) { this.setData({ error: error.message }); }
    finally { this.setData({ busy: false }); }
  },
  pick({ currentTarget, detail }) {
    const index = Number(currentTarget.dataset.index);
    const option = this.data.options[index];
    const selected = Number(detail.value);
    this.setData({ ['options[' + index + '].selected']: selected, ['form.' + option.key]: option.values[selected] });
  },
  visibility({ detail }) { this.setData({ 'form.visible': detail.value }); },
  async save({ detail }) {
    if (this.data.busy) return;
    const { gender, role, track, goal, collaboration, visible } = this.data.form;
    const { name, studentId, major, grade, enrollmentYear, phone, wechat, skills, bio } = detail.value;
    this.setData({ busy: true, error: '' });
    try {
      await request('/profile', { method: 'PUT', data: { name, studentId, major, grade,
        role, track, goal, collaboration, visible, skills, bio, registration: { gender, enrollmentYear, phone, wechat } } });
      toast('资料已保存');
      await this.onShow();
    } catch (error) { this.setData({ error: error.message }); }
    finally { this.setData({ busy: false }); }
  },
  async logout() {
    try { await signOut(); await this.onShow(); } catch (error) { report(error); }
  },
  team() { wx.navigateTo({ url: '/pages/team/index' }); },
  inbox() { wx.navigateTo({ url: '/pages/inbox/index' }); },
  messages() { wx.navigateTo({ url: '/pages/messages/index' }); },
  uploadResume() {
    wx.chooseMessageFile({ count: 1, type: 'file', extension: ['pdf'], success: ({ tempFiles }) => {
      const file = tempFiles[0];
      if (!file || file.size > 10 * 1024 * 1024) return toast('请选择不超过 10 MB 的 PDF。');
      wx.getFileSystemManager().readFile({ filePath: file.path,
        success: async ({ data }) => {
          try {
            await request('/profile/resume', { method: 'PUT', data,
              headers: { 'content-type': 'application/pdf', 'x-resume-name': encodeURIComponent(file.name) } });
            toast('简历已上传');
            await this.onShow();
          } catch (error) { report(error); }
        }, fail: report,
      });
    } });
  },
  viewResume() { if (this.data.viewer) openResume(this.data.viewer.id).catch(report); },
  async removeResume() {
    if (!await confirm('删除简历', '确认删除当前的 PDF 简历？')) return;
    try { await request('/profile/resume', { method: 'DELETE' }); await this.onShow(); } catch (error) { report(error); }
  },
});
