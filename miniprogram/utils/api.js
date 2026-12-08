const { apiOrigin } = require('../config');
const sessionKey = 'mathsoul:student-session';

function request(path, { method = 'GET', data, headers = {} } = {}) {
  const token = wx.getStorageSync(sessionKey);
  return new Promise((resolve, reject) => wx.request({
    url: apiOrigin.replace(/\/$/, '') + '/api' + path,
    method, data, timeout: 12000,
    header: { 'content-type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
    success({ statusCode, data: body }) {
      if (statusCode >= 200 && statusCode < 300) resolve(body);
      else {
        if (statusCode === 401 && token && !path.startsWith('/auth/')) wx.removeStorageSync(sessionKey);
        reject(new Error(body && body.error || '服务暂时不可用（' + statusCode + '）'));
      }
    },
    fail() { reject(new Error('连接失败，请检查网络及小程序接口地址。')); },
  }));
}

function query(values) {
  return Object.keys(values).filter((name) => values[name] !== '' && values[name] != null)
    .map((name) => encodeURIComponent(name) + '=' + encodeURIComponent(values[name])).join('&');
}

async function signIn(mode, data) {
  const { token } = await request('/auth/miniprogram/' + mode, { method: 'POST', data });
  if (!/^mp_[a-f0-9]{64}$/.test(token)) throw new Error('登录凭据格式不正确。');
  wx.setStorageSync(sessionKey, token);
}

async function signOut() {
  await request('/auth/logout', { method: 'POST' });
  wx.removeStorageSync(sessionKey);
}

function openResume(id) {
  const token = wx.getStorageSync(sessionKey);
  return new Promise((resolve, reject) => wx.downloadFile({
    url: apiOrigin.replace(/\/$/, '') + '/api/resumes/' + id,
    header: token ? { Authorization: 'Bearer ' + token } : {},
    success({ statusCode, tempFilePath }) {
      if (statusCode !== 200) return reject(new Error('无法读取这份简历。'));
      wx.openDocument({ filePath: tempFilePath, fileType: 'pdf', showMenu: true, success: resolve, fail: reject });
    },
    fail: reject,
  }));
}

module.exports = { request, query, signIn, signOut, openResume };
