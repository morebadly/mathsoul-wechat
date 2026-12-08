import { strToU8, zipSync } from 'fflate';
import { defaultSchool, roles } from '../shared/options.js';

const personColumns = ['姓名', '性别', '专业', '学号', '入学年份', '电话'];
export const registrationHeaders = [
  '参赛年份', '校内编号', '学校名称', '参赛组别',
  ...roles.flatMap((_, index) => personColumns.map((name) => `${name}${index + 1}`)),
  '导师姓名', '导师联系方式', '备注', '数模社团成员备注',
];

const widths = [12, 12, 28, 12, ...roles.flatMap(() => [14, 10, 25, 18, 14, 20]), 22, 34, 30, 30];
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';

function xmlText(value) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function personCells(member) {
  return member ? [member.name, member.gender, member.major, member.studentId, member.enrollmentYear, member.phone]
    : personColumns.map(() => '');
}

function registrationRow(team, contestYear) {
  const members = roles.flatMap((_, index) => personCells(team.members[index]));
  const advisor = team.advisor;
  const contact = advisor?.contacts?.map(({ value }) => value).join('；') ?? advisor?.contact ?? '';
  return [contestYear, team.campusNumber ?? String(team.id).padStart(3, '0'), defaultSchool, team.contestGroup, ...members,
    advisor?.name, contact, team.remarks, team.clubRemarks];
}

function unassignedRow(person, contestYear) {
  const members = roles.flatMap((_, index) => personCells(index === 0 ? person : undefined));
  return [contestYear, '', defaultSchool, '', ...members, '', '', '', ''];
}

function worksheet(entries) {
  const data = [registrationHeaders, ...entries];
  const rows = data.map((values, index) => {
    const row = index + 1;
    const cells = values.map((value, col) => {
      const address = String.fromCharCode(65 + col) + row;
      const style = row === 1 ? ' s="1"' : '';
      if (value == null || value === '') return `<c r="${address}"/>`;
      // Inline strings preserve identifiers and prevent spreadsheet formula evaluation.
      return `<c r="${address}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
    }).join('');
    return `<row r="${row}"${row === 1 ? ' ht="24" customHeight="1"' : ''}>${cells}</row>`;
  }).join('');
  const columns = widths.map((width, index) =>
    `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('');
  return `<worksheet xmlns="${spreadsheet}">
    <dimension ref="A1:Z${data.length}"/>
    <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <sheetFormatPr defaultRowHeight="16"/><cols>${columns}</cols>
    <sheetData>${rows}</sheetData><autoFilter ref="A1:Z${data.length}"/>
  </worksheet>`;
}

export function registrationWorkbook({ teams, unassigned }, contestYear) {
  const sheets = [['未入队同学', unassigned.map((person) => unassignedRow(person, contestYear))]];
  if (teams !== undefined) sheets.unshift(['参赛队导入表', teams.map((team) => registrationRow(team, contestYear))]);
  const sheetPart = (index) => `worksheets/sheet${index + 1}.xml`;
  const contentTypes = sheets.map((_, index) =>
    `<Override PartName="/xl/${sheetPart(index)}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
  const sheetNames = sheets.map(([name], index) => `<sheet name="${name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`);
  const relationships = sheets.map((_, index) =>
    `<Relationship Id="rId${index + 1}" Type="${office}/worksheet" Target="${sheetPart(index)}"/>`);
  const files = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      ${contentTypes.join('')}
      <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
    </Types>`,
    '_rels/.rels': `<Relationships xmlns="${packageRelationships}">
      <Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/>
    </Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${spreadsheet}" xmlns:r="${office}">
      <bookViews><workbookView/></bookViews><sheets>${sheetNames.join('')}</sheets>
    </workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${packageRelationships}">
      ${relationships.join('')}
      <Relationship Id="rId${sheets.length + 1}" Type="${office}/styles" Target="styles.xml"/>
    </Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${spreadsheet}">
      <fonts count="2"><font><sz val="10"/><name val="Microsoft YaHei"/></font>
        <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
        <fill><patternFill patternType="solid"><fgColor rgb="FF176B54"/><bgColor indexed="64"/></patternFill></fill></fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
        <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
    </styleSheet>`,
  };
  sheets.forEach(([, entries], index) => { files[`xl/${sheetPart(index)}`] = worksheet(entries); });
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, content]) =>
    [name, strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${content}`)]))));
}
