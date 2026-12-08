import { collaborationOptions, defaultSchool } from '../shared/options.js';

export const demoAccounts = {
  captain: 'captain@mcm.example',
  member: 'member@mcm.example',
  admin: 'admin@mcm.example',
};

const listings = [
  ['零点迭代', '开放跨校组队', 'C题', '冲刺 M 奖', '线上协作',
    '擅长统计与论文排版，已经开始练习历年题。想找能用 Python 把模型落地的伙伴。', ['建模', '论文']],
  ['分形实验室', '开放跨校组队', 'E题', '扎实完赛', '线下协作',
    '想做环境与可持续方向。已有数据分析和建模经验，想找对英文写作有兴趣的队友。', ['编程', '建模']],
  ['沿途有解', '开放跨校组队', 'B题', '扎实完赛', '线上协作',
    '备赛以每周一次模拟为主，偏好运筹与优化。欢迎愿意一起推导、复盘的建模搭档。', ['编程', '论文']],
  ['寻优事务所', '开放跨校组队', 'A题', '初次体验', '线下协作',
    '想从做完一道历年题开始。熟悉 Python 和数据可视化，欢迎一起摸索建模与写作。', ['编程']],
  ['坐标以外', '开放跨校组队', 'F题', '冲刺 F 奖', '线上协作',
    '偏好政策、城市与交通方向。希望提前磨合，有兴趣做数据分析的同学可以发来申请。', ['建模', '论文']],
  ['回归原点', '开放跨校组队', 'D题', '扎实完赛', '线下协作',
    '在准备中英文写作模板和图表规范，希望找愿意一起做两轮模拟的同学。', ['论文']],
];

const candidates = [
  [demoAccounts.member, '顾清禾', '大二', '计算机科学与技术', '编程', 'C题', '冲刺 M 奖', '线上协作',
    'Python、数据清洗、可视化', '做过统计学习课程项目，想找队友一起练习两套历年题。'],
  ['candidate2@mcm.example', '林知远', '大三', '数学与应用数学', '建模', 'B题', '扎实完赛', '线上协作',
    '运筹优化、MATLAB', '对优化与图论感兴趣，能负责建模推导与敏感性分析。'],
  ['candidate3@mcm.example', '许时安', '大二', '俄语', '论文', 'E题', '扎实完赛', '线下协作',
    '英文写作、LaTeX、图表排版', '喜欢用清楚的结构解释模型，周末可以固定参加备赛。'],
  ['candidate4@mcm.example', '程予白', '大一', '计算机科学与技术', '编程', 'A题', '初次体验', '线下协作',
    'Python、Pandas', '第一次参加美赛，希望找愿意一起学习、互相补位的队友。'],
  ['candidate5@mcm.example', '陆星野', '大三', '统计学', '建模', 'C题', '冲刺 M 奖', '线上协作',
    '统计推断、时间序列', '可以负责数据探索和模型检验，想和擅长实现的队友一起备赛。'],
  ['candidate6@mcm.example', '沈墨', '大二', '英语', '论文', 'F题', '扎实完赛', '线上协作',
    '英文写作、图表设计', '喜欢把推导写成清晰的故事，平时可以在线协作文稿。'],
  ['candidate7@mcm.example', '许澄', '大三', '信息与计算科学', '编程', 'B题', '冲刺 H 奖', '线下协作',
    '数值计算、Python', '擅长数值模拟和结果复现，周末可以一起练题。'],
];

const demoTeamGrade = '大二';
const demoTeamMajor = '数学与应用数学';

function demoTeamEmail(index, position) {
  return index === 0 && position === 0
    ? demoAccounts.captain : `team${index + 1}-${position + 1}@mcm.example`;
}

function seedDemoStudentId(run, email) {
  run(`INSERT INTO student_identifiers (userId, studentId)
       SELECT p.userId, ? FROM profiles p JOIN users u ON u.id = p.userId WHERE u.email = ?
       ON CONFLICT(userId) DO NOTHING`, `DEMO-${email.split('@')[0].toUpperCase()}`, email);
}

function updateDemoData(run) {
  function updateProfile(email, grade, major, track, goal, collaboration) {
    run(`UPDATE profiles SET school = ?, grade = COALESCE(NULLIF(grade, ''), ?),
      major = COALESCE(NULLIF(major, ''), ?),
      availability = CASE WHEN availability IN (?, ?) THEN availability ELSE ? END,
      track = CASE WHEN goal = '冲刺获奖' AND track IN ('均可', 'MCM', 'ICM') THEN ? ELSE track END,
      goal = CASE WHEN goal = '冲刺获奖' THEN ? ELSE goal END
      WHERE userId = (SELECT id FROM users WHERE email = ?)`,
    defaultSchool, grade, major, ...collaborationOptions, collaboration, track, goal, email);
    seedDemoStudentId(run, email);
  }

  for (const [email, , grade, major, , track, goal, collaboration] of candidates) {
    updateProfile(email, grade, major, track, goal, collaboration);
  }
  for (const [index, [name, , track, goal, collaboration, , memberRoles]] of listings.entries()) {
    run(`UPDATE teams
      SET availability = CASE WHEN availability IN (?, ?) THEN availability ELSE ? END,
        track = CASE WHEN goal = '冲刺获奖' AND track IN ('均可', 'MCM', 'ICM') THEN ? ELSE track END,
        goal = CASE WHEN goal = '冲刺获奖' THEN ? ELSE goal END
      WHERE name = ? AND captainId = (SELECT id FROM users WHERE email = ?)`,
    ...collaborationOptions, collaboration, track, goal, name, demoTeamEmail(index, 0));
    for (const [position] of memberRoles.entries()) {
      updateProfile(demoTeamEmail(index, position), demoTeamGrade, demoTeamMajor, track, goal, collaboration);
    }
  }
}

export function seedDemo({ get, run }) {
  if (get('SELECT 1 FROM users WHERE email = ?', demoAccounts.captain)) {
    updateDemoData(run);
    return;
  }

  function person(email, name, grade, major, role, track, goal, collaboration, skills, bio, visible) {
    const { lastInsertRowid: id } = run('INSERT INTO users (email) VALUES (?)', email);
    run(`INSERT INTO profiles (userId, name, school, role, track, goal, availability, skills, bio, visible, grade, major)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, name, defaultSchool, role, track, goal, collaboration, skills, bio, visible, grade, major);
    seedDemoStudentId(run, email);
    return id;
  }

  for (const candidate of candidates.toReversed()) person(...candidate, 1);
  const names = ['周言', '梁一可', '苏岑', '陈之越', '江辰', '李映南', '吴欣', '罗思远', '方庭', '孟然'];
  let nameIndex = names.length;
  for (const [index, listing] of listings.entries().toArray().reverse()) {
    const [name, school, track, goal, collaboration, description, memberRoles] = listing;
    const memberIds = memberRoles.map((role, position) => {
      return person(demoTeamEmail(index, position), names[--nameIndex],
        demoTeamGrade, demoTeamMajor, role, track, goal, collaboration, '', '', 0);
    });
    const { lastInsertRowid: teamId } = run(`INSERT INTO teams
      (captainId, name, school, track, goal, availability, description, code)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    memberIds[0], name, school, track, goal, collaboration, description, `MCMDEMO00${index + 1}`);
    for (const [position, role] of memberRoles.entries()) {
      run('INSERT INTO memberships VALUES (?, ?, ?)', memberIds[position], teamId, role);
    }
  }
}
