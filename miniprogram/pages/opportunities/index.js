const { request, query } = require('../../utils/api');
const { report, toast } = require('../../utils/ui');

const savedKey = 'mathsoul:chances-saved';
const drawsKey = 'mathsoul:chances-draws';
const dayKey = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
function daily() {
  const record = wx.getStorageSync(drawsKey);
  return record?.day === dayKey() ? record : { day: dayKey(), count: 0, events: [], careers: [] };
}
const fields = [['category','类型'], ['region','地区'], ['city','城市'], ['field','领域'], ['format','形式'], ['status','状态']];

Page({
  data: { kind: 'events', view: 'catalog', keyword: '', filter: {}, filters: [], items: [], cards: [], saved: [],
    page: 1, pages: 0, total: 0, remaining: 10, loading: false, error: '' },
  onShow() {
    const saved = wx.getStorageSync(savedKey) || [];
    this.setData({ saved, remaining: 10 - daily().count });
    this.load();
  },
  async load() {
    if (this.data.view === 'saved') {
      this.setData({ items: this.data.saved, pages: 0, error: '', loading: false });
      return;
    }
    const sequence = this.sequence = (this.sequence || 0) + 1;
    const { kind, page, keyword, filter } = this.data;
    this.setData({ loading: true, error: '' });
    try {
      const data = await request('/opportunities?' + query({ kind, page, q: keyword, ...filter }));
      if (sequence !== this.sequence || this.data.view !== 'catalog') return;
      const filters = fields.filter(([name]) => data.filters[name].length).map(([name, label]) => {
        const values = [''].concat(data.filters[name]);
        return { name, label, values, labels: ['全部' + label].concat(data.filters[name]),
          selected: Math.max(0, values.indexOf(filter[name] || '')) };
      });
      this.setData({ items: data.items, filters, page: data.page, pages: data.pages, total: data.total });
    } catch (error) {
      if (sequence === this.sequence) this.setData({ error: error.message });
    } finally {
      if (sequence === this.sequence) this.setData({ loading: false });
    }
  },
  changeKind({ currentTarget }) {
    this.setData({ kind: currentTarget.dataset.kind, view: 'catalog', page: 1, filter: {}, cards: [] });
    this.load();
  },
  toggleSaved() {
    this.setData({ view: this.data.view === 'catalog' ? 'saved' : 'catalog', page: 1, cards: [] });
    this.load();
  },
  changeKeyword({ detail }) { this.setData({ keyword: detail.value }); },
  search() { this.setData({ page: 1 }); this.load(); },
  changeFilter({ detail, currentTarget }) {
    const name = currentTarget.dataset.name;
    const filter = this.data.filters.find((item) => item.name === name);
    this.setData({ filter: { ...this.data.filter, [name]: filter.values[Number(detail.value)] }, page: 1 });
    this.load();
  },
  turn({ currentTarget }) {
    this.setData({ page: this.data.page + Number(currentTarget.dataset.step) });
    this.load();
  },
  async draw() {
    if (this.drawing) return;
    const record = daily();
    const { kind } = this.data;
    if (record.count >= 10) return toast('今天的 10 次已用完。');
    this.drawing = true;
    try {
      const { items, day } = await request('/opportunities/draw?' + query({ kind, seen: record[kind].join(',') }));
      const next = day === record.day ? record : { day, count: 0, events: [], careers: [] };
      next.count++;
      next[kind] = Array.from(new Set(next[kind].concat(items.map((item) => item.id))));
      wx.setStorageSync(drawsKey, next);
      this.setData({ cards: this.data.kind === kind ? items.map((item) => ({ ...item, flipped: false })) : [],
        remaining: 10 - next.count });
    } catch (error) { report(error); }
    finally { this.drawing = false; }
  },
  flip({ currentTarget }) {
    const { index } = currentTarget.dataset;
    this.setData({ ['cards[' + index + '].flipped']: true });
  },
  save({ currentTarget }) {
    const id = currentTarget.dataset.id;
    const item = this.data.items.concat(this.data.cards).find((entry) => entry.id === id);
    if (!item) return;
    const exists = this.data.saved.some((entry) => entry.id === id);
    const saved = exists ? this.data.saved.filter((entry) => entry.id !== id) : [item].concat(this.data.saved);
    wx.setStorageSync(savedKey, saved);
    this.setData({ saved });
    if (this.data.view === 'saved') this.load();
    toast(exists ? '已取消收藏' : '已收藏');
  },
  copy({ currentTarget }) {
    const id = currentTarget.dataset.id;
    const item = this.data.items.concat(this.data.cards).find((entry) => entry.id === id);
    if (item) wx.setClipboardData({ data: item.url });
  },
});
