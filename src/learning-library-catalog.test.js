import assert from 'node:assert/strict';
import test from 'node:test';
import { groupLibraryFiles, librarySections } from './learning-library-catalog.js';

function file(id, name, kind, collection, overrides = {}) {
  return { id, name, title: name, kind, year: 2024, problem: 'A', ext: '.pdf', collections: [collection], ...overrides };
}

test('verified paper versions share a group across archives without absorbing other papers on the same problem', () => {
  const groups = groupLibraryFiles([
    file('chinese', '2024A题武大中文版.pdf', 'translation', 'translated-papers'),
    file('original-copy', '2024A题武大.pdf', 'paper', 'translated-papers'),
    file('original', '2400996.pdf', 'paper', 'mcm-2024', { detail: 'Adaptive Sex of Lamprey · 七鳃鳗' }),
    file('different-team', '2405424.pdf', 'paper', 'mcm-2024'),
    file('unknown-translation', '中文译稿.pdf', 'translation', 'translated-papers'),
  ]);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].title, 'Adaptive Sex of Lamprey');
  assert.equal(groups[0].school, '武大');
  assert.equal(groups[0].bilingual, true);
  assert.deepEqual(new Set(groups[0].files.map(({ id }) => id)), new Set(['original', 'original-copy', 'chinese']));
  assert.equal(groups[1].bilingual, false);
  assert.equal(groups[2].bilingual, false);
});

test('problem translations and data stay with the question rather than a team paper', () => {
  const files = [
    file('data', 'BCHAIN-MKPRU.csv', 'data', 'mcm-2022', { ext: '.csv' }),
    file('paper-en', '2209812(1).pdf', 'paper', 'mcm-2022'),
    file('paper-zh', '2209812_翻译版(1).pdf', 'translation', 'mcm-2022'),
    file('problem-zh', '22年A翻译.docx', 'problem', 'mcm-2022', { ext: '.docx' }),
    file('problem-en', '2022_MCM_Problem_A.pdf', 'problem', 'mcm-2022'),
  ].map((entry) => ({ ...entry, year: 2022 }));
  const [section] = librarySections(groupLibraryFiles(files));
  assert.equal(section.year, 2022);
  assert.equal(section.groups.length, 2);
  const [problem, paper] = section.groups;
  assert.equal(problem.isProblem, true);
  assert.equal(problem.bilingual, true);
  assert.deepEqual(problem.files.map(({ id }) => id), ['problem-en', 'problem-zh', 'data']);
  assert.equal(paper.team, '2209812');
  assert.equal(paper.bilingual, true);
  assert.deepEqual(paper.files.map(({ id }) => id), ['paper-en', 'paper-zh']);
});
