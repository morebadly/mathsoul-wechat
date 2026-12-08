export const siteName = 'MathSoul';
export const defaultSchool = '深圳北理莫斯科大学';
export const roles = ['建模', '编程', '论文'];
export const goalLabels = {
  初次体验: '初次体验',
  扎实完赛: '扎实完赛（S · Successful Participant）',
  '冲刺 H 奖': '冲刺 H 奖（Honorable Mention）',
  '冲刺 M 奖': '冲刺 M 奖（Meritorious）',
  '冲刺 F 奖': '冲刺 F 奖（Finalist）',
  '冲刺 O 奖': '冲刺 O 奖（Outstanding Winner）',
};
export const goals = Object.keys(goalLabels);
export const collaborationOptions = ['线上协作', '线下协作'];
export const registrationGenders = ['男', '女', '其他'];

export function missingRegistrationField({ profile, hasStudentId, registration } = {}) {
  if (!profile?.name || !profile.grade || !profile.major) return '报名资料';
  if (!hasStudentId) return '学号';
  if (!registration?.gender) return '性别';
  if (!registration.enrollmentYear) return '入学年份';
  if (!registration.phone) return '电话号码';
  return null;
}

export const exchangeModes = {
  phone: { label: '手机号', fields: ['phone'] },
  wechat: { label: '微信号', fields: ['wechat'] },
  both: { label: '手机号和微信号', fields: ['phone', 'wechat'] },
};

export function availableExchangeModes(connections) {
  if (connections.some(({ status }) => status === 'pending')) return [];
  const shared = new Set(connections.filter(({ status }) => status === 'accepted').flatMap(({ exchangeMode, sharesPhone }) =>
    exchangeModes[exchangeMode]?.fields ?? (sharesPhone ? ['phone'] : [])));
  return Object.keys(exchangeModes).filter((mode) => exchangeModes[mode].fields.some((field) => !shared.has(field)));
}
const mcmProblems = ['A题', 'B题', 'C题'];
const icmProblems = ['D题', 'E题', 'F题'];
const problemLabels = (problems, contest) => Object.fromEntries(
  problems.map((problem) => [problem, `${problem}（${contest}）`]),
);
export const trackLabels = {
  均可: '均可',
  MCM: 'MCM（A–C 题均可）',
  ...problemLabels(mcmProblems, 'MCM'),
  ICM: 'ICM（D–F 题均可）',
  ...problemLabels(icmProblems, 'ICM'),
};
export const tracks = Object.keys(trackLabels);

export function trackIncludes(selection, track) {
  return selection === track || (selection === 'MCM' && mcmProblems.includes(track)) ||
    (selection === 'ICM' && icmProblems.includes(track));
}
export const statusLabels = {
  pending: '待处理', accepted: '已加入', declined: '已婉拒',
  withdrawn: '已撤回', closed: '已失效',
};
