import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/db.js';
import { toDbDate } from '../../src/utils/dbDates.js';
import { buildFixture, runAndWait, submitSteps, YM } from './fixture.js';

let f;
const P = `/api/v1/payroll/periods/${YM}`;
const binary = (res, done) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};
const book = async (path) => {
  const r = await f.agent.get(path).buffer(true).parse(binary);
  expect(r.status).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(r.body);
  return wb;
};

beforeAll(async () => {
  f = await buildFixture();
  // C joins this month.
  await prisma.employee.update({ where: { id: f.employees.C }, data: { joined_on: toDbDate(`${YM}-10`) } });
  await prisma.employeeSalary.updateMany({ where: { employee_id: f.employees.C }, data: { valid_from: toDbDate(`${YM}-10`) } });
  await submitSteps(f.agent, YM, 6);
  expect((await runAndWait(f.agent, YM)).status).toBe('DONE');
});
afterAll(async () => { await prisma.$disconnect(); });

describe('Report formats', () => {
  it('the salary register ends with remarks and lists joiners after regular employees', async () => {
    const reg = (await f.agent.get(`${P}/report/register`)).body.data;
    expect(reg.columns.at(-1).key).toBe('remarks');
    const d = reg.rows.find((r) => r.employee_id === f.employees.C);
    expect(d).toMatchObject({ section: 'JOINER', remarks: 'Joined 10 August 2026' });
    expect(reg.rows.at(-1).employee_id).toBe(f.employees.C);
    const sheet = (await book(`${P}/report/register?format=xlsx`)).getWorksheet('Salary Sheet');
    const headings = [];
    sheet.eachRow((row) => { const v = String(row.getCell(1).value ?? ''); if (/^(Regular employees|Joiners this month) \(\d+\)$/.test(v)) headings.push(v); });
    expect(headings).toEqual([`Regular employees (${reg.rows.length - 1})`, 'Joiners this month (1)']);
  });

  it('the bank file numbers its payees and has no payment-type column; downloads carry a title, a styled header and a TOTAL', async () => {
    const bank = (await f.agent.get(`${P}/report/bank`)).body.data;
    expect(bank.columns.map((c) => c.key)).toEqual(['sno', 'code', 'name', 'account', 'ifsc', 'bank', 'amount']);
    expect(bank.rows.map((r) => r.sno)).toEqual(bank.rows.map((_, i) => i + 1));
    const ws = (await book(`${P}/report/bank?format=xlsx`)).worksheets[0];
    expect(ws.getCell('A1').value).toBe('Test Co');
    expect(String(ws.getCell('A2').value)).toMatch(/^Bank transfer/);
    expect(ws.getRow(5).getCell(1).value).toBe('S.No');
    expect(ws.getRow(5).getCell(1).fill.fgColor.argb).toBe('FF148B80');
    expect(ws.getRow(6).getCell(1).value).toBe(1);
    const totalRow = ws.getRow(5 + bank.rows.length + 1);
    expect(totalRow.getCell(1).value).toBe('TOTAL');
    expect(totalRow.getCell(3).value).toBe(`${bank.rows.length} payees`);
    expect(totalRow.getCell(7).value.formula).toBe(`SUM(G6:G${5 + bank.rows.length})`);
    expect(totalRow.getCell(7).value.result).toBe(bank.totals.amount / 100);
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 5 });
    expect(ws.pageSetup).toMatchObject({ paperSize: 9, fitToWidth: 1, printTitlesRow: '5:5' });
  });
});
