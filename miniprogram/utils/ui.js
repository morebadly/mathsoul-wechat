function toast(title) { wx.showToast({ title, icon: 'none' }); }
function report(error) { toast(error.message || '操作失败，请重试。'); }
function confirm(title, content) {
  return new Promise((resolve) => wx.showModal({ title, content, success: ({ confirm: ok }) => resolve(ok),
    fail: () => resolve(false) }));
}
function choose(options) {
  if (!options.length) return Promise.resolve(null);
  return new Promise((resolve) => wx.showActionSheet({
    itemList: options, success: ({ tapIndex }) => resolve(tapIndex), fail: () => resolve(null),
  }));
}
function formatOptions(options, fill = false) {
  return Object.entries({ role: options.roles, track: Object.keys(options.tracks), goal: Object.keys(options.goals),
    collaboration: options.collaboration, gender: options.genders }).map(([key, values]) => ({
    key, values: fill ? [''].concat(values) : values,
    labels: (fill ? [''].concat(values) : values).map((value) => value
      ? (options.tracks[value] || options.goals[value] || value) : '请选择'),
  }));
}
module.exports = { toast, report, confirm, choose, formatOptions };
