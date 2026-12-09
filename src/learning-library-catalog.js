export const libraryKinds = {
  problem: '历年赛题', paper: '论文原文', translation: '中文译稿', analysis: '模型与写作分析',
  results: '比赛成绩', data: '赛题数据', guide: '目录与说明',
};

// Team control numbers checked against the cover pages in the translation collection.
const translatedPapers = new Map([
  ['2024A题武大', ['2400996', '武大']], ['2024B题同济', ['2419984', '同济']],
  ['2024C题人大', ['2401445', '人大']], ['2024D题美国哈维穆德学院', ['2429211', '美国哈维穆德学院']],
  ['2024E题深大', ['2410889', '深大']], ['2024F题人大', ['2409949', '人大']],
  ['2023B题美国杜克大学', ['2318300', '美国杜克大学']],
  ['2022C题美国哥伦比亚大学', ['2229059', '美国哥伦比亚大学']],
  ['2021D题美国威廉与玛丽学院', ['2124668', '美国威廉与玛丽学院']],
]);

function paperIdentity(file) {
  if (file.collections.includes('competition-papers')) {
    return file.title.match(/^20\d{2} [A-F] 题 · (\d{7}) · /)?.slice(1) ?? [];
  }
  if (file.collections.includes('translated-papers')) {
    const named = translatedPapers.get(file.name.replace(/(?:中文版)?\.pdf$/i, ''));
    if (named) return named;
  }
  if (file.kind === 'paper' || file.kind === 'translation') {
    return file.name.match(/^(\d{5,7})(?:_翻译版)?(?:\(\d+\))*\.pdf$/i)?.slice(1) ?? [];
  }
  return [];
}

export function libraryFileLabel(file) {
  switch (file.kind) {
    case 'problem':
      if (/Addendum|附录/i.test(file.name)) return '赛题附录';
      return /翻译|中文/.test(file.name) ? '中文赛题' : '英文赛题';
    case 'translation': return file.ext === '.txt' ? '中文译稿（可检索文本）' : '中文译稿';
    case 'paper': return '英文原文';
    default: return libraryKinds[file.kind];
  }
}

const fileOrder = {
  英文赛题: 0, 中文赛题: 1, 赛题附录: 2, 赛题数据: 3,
  英文原文: 0, 中文译稿: 1, '中文译稿（可检索文本）': 2, 模型与写作分析: 3,
};

export function groupLibraryFiles(files) {
  const groups = new Map();
  for (const file of files) {
    const { year, problem, kind } = file;
    const isProblem = Boolean(year && problem && (kind === 'problem' || kind === 'data'));
    const [team, school] = isProblem ? [] : paperIdentity(file);
    const topic = `${year || ''}-${problem || ''}`;
    const key = isProblem ? `problem-${topic}` : team && year && problem ? `paper-${topic}-${team}` : file.id;
    if (!groups.has(key)) groups.set(key, { key, year, problem, team, isProblem, files: [] });
    const group = groups.get(key);
    if (school) group.school = school;
    group.files.push({ ...file, label: libraryFileLabel(file) });
  }

  for (const group of groups.values()) {
    group.files.sort((a, b) => (fileOrder[a.label] ?? 0) - (fileOrder[b.label] ?? 0) ||
      a.name.localeCompare(b.name));
    const variants = new Set(group.files.map(({ label }) => label));
    group.bilingual = (variants.has('英文原文') && (variants.has('中文译稿') || variants.has('中文译稿（可检索文本）'))) ||
      (variants.has('英文赛题') && variants.has('中文赛题'));
    const original = group.files.find((file) => file.kind === 'paper' && file.detail);
    const problem = group.files.find((file) => file.kind === 'problem' && file.label === '英文赛题');
    if (group.isProblem) {
      group.title = problem?.title.split(' · ').at(-1);
      if (group.title === '官方英文题目') group.title = undefined;
    } else if (group.team) {
      group.title = original?.detail.split(' · ')[0];
      if (group.title?.startsWith('（摘要页未印标题')) group.title = undefined;
    } else {
      group.title = group.files[0].title;
    }
  }
  const priority = (group) => group.isProblem ? 0 : group.bilingual ? 1 : group.team ? 2 : 3;
  return [...groups.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) ||
    (a.problem || 'Z').localeCompare(b.problem || 'Z') || priority(a) - priority(b) ||
    (a.team ?? a.title ?? '').localeCompare(b.team ?? b.title ?? ''));
}

export function librarySections(groups) {
  const sections = [];
  for (const group of groups) {
    const section = sections.at(-1);
    if (section && section.year === group.year && section.problem === group.problem) {
      section.groups.push(group);
    } else {
      sections.push({ year: group.year, problem: group.problem, groups: [group] });
    }
  }
  return sections;
}
