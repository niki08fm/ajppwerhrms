import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { istMidnight } from '@ajpwer/shared';
import { prisma } from '../../src/config/db.js';
import { invalidatePrincipal } from '../../src/middleware/auth.js';
import { buildMonthlyAttendanceReport, renderAttendanceReport } from '../../src/services/attendance-reports.service.js';
import { toDbDate } from '../../src/utils/dbDates.js';
import { app, buildFixture, YM } from './fixture.js';

let f;
const PATH = '/api/v1/attendance/reports';
const binary = (res, done) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};
async function download(path, query) {
  const response = await f.agent.get(`${PATH}/${path}`).query(query).buffer(true).parse(binary);
  expect(response.status).toBe(200);
  return response;
}
async function workbook(response) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(response.body);
  return book;
}
const col = (sheet, label) => sheet.getRow(6).values.findIndex((v) => v === label);
const pageCount = (buffer) => [...buffer.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length;
async function mutatePunches(fn) {
  // Production punches are immutable; fixture edits explicitly use the retention
  // switch inside an isolated test-database transaction.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL ajpwer.retention = 'on'");
    await fn(tx);
  });
}
function punch(employeeId, direction, date, minute) {
  const at = new Date(istMidnight(date).getTime() + minute * 60_000);
  return { employee_id: employeeId, site_id: f.siteId, direction, punched_at: at, client_punched_at: at, work_date: toDbDate(date), method: 'FACE' };
}

beforeEach(async () => { f = await buildFixture(); });
afterAll(async () => { await prisma.$disconnect(); });

describe('Downloadable attendance registers', () => {
  it('requires both attendance read and report export, and rejects malformed periods and formats', async () => {
    const query = { ym: YM, report: 'summary', format: 'xlsx' };
    expect((await request(app).get(`${PATH}/monthly`).query(query)).status).toBe(401);
    const user = await prisma.appUser.findFirst({ where: { email: 'hr@test.in' }, include: { role: true } });
    for (const permission of ['reports.export', 'attendance.read']) {
      await prisma.role.update({ where: { id: user.role_id }, data: { permissions: user.role.permissions.filter((p) => p !== permission) } });
      invalidatePrincipal(user.id);
      expect((await f.agent.get(`${PATH}/monthly`).query(query)).status).toBe(403);
    }
    await prisma.role.update({ where: { id: user.role_id }, data: { permissions: user.role.permissions } });
    invalidatePrincipal(user.id);
    for (const bad of [{ ym: '2026-13' }, { report: 'something' }, { format: 'html' }, { dept: 'not-a-department-id' }]) {
      expect((await f.agent.get(`${PATH}/monthly`).query({ ...query, ...bad })).status).toBe(422);
    }
    expect((await f.agent.get(`${PATH}/daily`).query({ date: 'bad-date', format: 'pdf' })).status).toBe(422);
  });

  it('exports all filtered employees, not only the current page', async () => {
    const report = await download('monthly', { ym: YM, report: 'summary', format: 'xlsx', page: 99, limit: 1 });
    expect(report.headers['content-type']).toMatch(/spreadsheetml/);
    expect(report.headers['content-disposition']).toContain(`attendance-summary-${YM}.xlsx`);
    expect(report.headers['cache-control']).toBe('no-store');
    const sheet = (await workbook(report)).getWorksheet('Monthly summary');
    expect(sheet.getRow(6).getCell(13).value).toBe('OT hours');
    expect(sheet.getRow(6).getCell(14).value).toBe('Late minutes');
    expect(sheet.getRow(6).getCell(15).value).toBe('Corrected days');
    expect([7, 8, 9].map((i) => sheet.getRow(i).getCell(1).value)).toEqual(['T001', 'T002', 'T003']);
    expect(sheet.getRow(10).getCell(2).value).toBe('TOTAL');
    const filtered = await download('monthly', { ym: YM, report: 'summary', format: 'xlsx', q: 'Person B', dept: f.deptId, pay_group: f.payGroupId, site: f.siteId });
    const filteredSheet = (await workbook(filtered)).getWorksheet('Monthly summary');
    expect(filteredSheet.getRow(7).getCell(1).value).toBe('T002');
    expect(filteredSheet.getRow(8).getCell(2).value).toBe('TOTAL');
  });

  it('reports corrected shift shortfall independently of arrival delays and totals OT', async () => {
    // A 9-hour shift (09:00–18:00): a full day should serve 8 h 45 m.
    await prisma.shift.updateMany({ data: { end_min: 1080 } });
    await mutatePunches(async (tx) => {
      const outs = await tx.punch.findMany({ where: { direction: 'OUT' }, select: { id: true, employee_id: true, work_date: true } });
      await tx.punch.deleteMany({ where: { direction: 'OUT' } });
      await tx.punch.createMany({ data: outs.map((p) => punch(p.employee_id, 'OUT', p.work_date.toISOString().slice(0, 10), 1080)) });
    });
    const overtime = await prisma.policy.create({ data: { policy_key: crypto.randomUUID(), kind: 'OVERTIME', name: 'Report OT', version: 1, valid_from: toDbDate('2025-04-01'), rules: { multiplier: 2, base: 'BASIC', divisor: null, hours_per_day: 9, after_min: 0, rounding_min: 1, monthly_cap_min: null, counts_from: 'STANDARD_DAY' } } });
    await prisma.payGroupPolicy.create({ data: { pay_group_id: f.payGroupId, policy_id: overtime.id } });
    const corrected = async (date, inMin, outMin) => {
      const response = await f.agent.post('/api/v1/attendance/overrides').send({ employee_id: f.employees.A, work_date: date, mode: 'TIMES', in_min: inMin, out_min: outMin, reason_text: 'Actual times confirmed by HR' });
      expect(response.status, JSON.stringify(response.body)).toBe(201);
    };
    await corrected(`${YM}-03`, 540, 1050); // 8h30m: 15m short of 8h45m.
    await corrected(`${YM}-04`, 540, 1065); // 8h45m: not short.
    await corrected(`${YM}-05`, 600, 1140); // Late arrival, full 9h: no shortfall.
    await corrected(`${YM}-06`, 540, 1200); // 11h: 2h OT.
    const report = await download('monthly', { ym: YM, report: 'summary', format: 'xlsx', q: 'Person A' });
    const sheet = (await workbook(report)).getWorksheet('Monthly summary');
    const summary = (await f.agent.get('/api/v1/attendance/month').query({ ym: YM })).body.data.rows.find((r) => r.employee.id === f.employees.A).attendance_summary;
    expect(sheet.getRow(7).getCell(col(sheet, 'Late minutes')).value).toBe(summary.late_minutes);
    expect(summary.late_minutes).toBe(15);
    const detailed = await buildMonthlyAttendanceReport(prisma, { ym: YM, report: 'detailed', q: 'Person A' }, '2026-09-01');
    expect(detailed.rows[0].details.find((d) => d.date === `${YM}-03`).late_minutes).toBe(15);
    expect(detailed.rows[0].details.find((d) => d.date === `${YM}-04`).late_minutes).toBe(0);
    expect(detailed.rows[0].details.find((d) => d.date === `${YM}-05`).late_minutes).toBe(0);
    expect(detailed.rows[0].details.find((d) => d.date === `${YM}-06`).ot_min).toBe(120);
    // 2 h on the 6th, and 15 m on the 5th: in at 10:00, overtime from 18:45, out at 19:00.
    expect(detailed.rows[0].details.find((d) => d.date === `${YM}-05`).ot_min).toBe(15);
    expect(sheet.getRow(7).getCell(col(sheet, 'OT hours')).value).toBe(2.25);
  });

  it('uses applied and automatic paid leave before the final LOP, while retaining raw absent days', async () => {
    for (const day of ['03', '04', '05', '06']) {
      expect((await f.agent.post('/api/v1/attendance/overrides').send({ employee_id: f.employees.A, work_date: `${YM}-${day}`, mode: 'MARK', status: 'ABSENT', reason_text: 'Confirmed absence' })).status).toBe(201);
    }
    for (const [employee, type, days] of [['A', 'PL', 2], ['B', 'SL', 2]]) {
      expect((await f.agent.post('/api/v1/leave/adjustments').send({ employee_id: f.employees[employee], leave_type: type, date: `${YM}-01`, days, reason: 'Opening leave balance' })).status).toBe(201);
    }
    const applied = await f.agent.post('/api/v1/leave').send({ employee_id: f.employees.B, leave_type: 'SL', from_date: `${YM}-10`, to_date: `${YM}-11`, days: 2, reason: 'Approved sick leave' });
    expect(applied.status).toBe(201);
    expect((await f.agent.post(`/api/v1/leave/${applied.body.data.id}/decide`).send({ decision: 'APPROVE' })).status).toBe(200);
    const report = await download('monthly', { ym: YM, report: 'summary', format: 'xlsx' });
    const sheet = (await workbook(report)).getWorksheet('Monthly summary');
    const a = sheet.getRow(7), b = sheet.getRow(8);
    expect(a.getCell(col(sheet, 'Absent days')).value).toBe(4);
    expect(a.getCell(col(sheet, 'Auto paid leave')).value).toBe(3);
    expect(a.getCell(col(sheet, 'Final LOP')).value).toBe(1);
    expect(b.getCell(col(sheet, 'Absent days')).value).toBe(2);
    expect(b.getCell(col(sheet, 'Paid leave applied')).value).toBe(2);
    expect(b.getCell(col(sheet, 'Final LOP')).value).toBe(0);
    expect(sheet.getRow(3).getCell(1).value).toContain('TOTAL FINAL LOP: 1 days');
  });

  it('exports a block per person for A4 portrait: status, in and out below each date, corrected days in violet, and month totals', async () => {
    // This fixture intentionally separates an unpaid absence from an approved
    // paid leave day; automatic cover is tested by the earlier leave case.
    const leavePolicy = await prisma.policy.findFirst({ where: { kind: 'LEAVE' } });
    await prisma.policy.update({ where: { id: leavePolicy.id }, data: { rules: { ...leavePolicy.rules, types: leavePolicy.rules.types.map((type) => ({ ...type, auto_apply: false })) } } });
    await mutatePunches(async (tx) => {
      await tx.punch.deleteMany({ where: { employee_id: f.employees.A, work_date: toDbDate(`${YM}-03`), direction: 'OUT' } });
      await tx.punch.deleteMany({ where: { employee_id: f.employees.B, work_date: toDbDate(`${YM}-04`), direction: 'IN' } });
    });
    // Effective absence must be obvious even when original physical punches are
    // retained underneath HR's correction for audit.
    expect((await f.agent.post('/api/v1/attendance/overrides').send({ employee_id: f.employees.C, work_date: `${YM}-05`, mode: 'MARK', status: 'ABSENT', reason_text: 'Original punches do not count for this day' })).status).toBe(201);
    expect((await f.agent.post('/api/v1/leave/adjustments').send({ employee_id: f.employees.C, leave_type: 'SL', date: `${YM}-01`, days: 1, reason: 'Available paid sick leave' })).status).toBe(201);
    const paid = await f.agent.post('/api/v1/leave').send({ employee_id: f.employees.C, leave_type: 'SL', from_date: `${YM}-06`, to_date: `${YM}-06`, days: 1, reason: 'Approved paid leave supersedes original punches' });
    expect(paid.status).toBe(201);
    expect((await f.agent.post(`/api/v1/leave/${paid.body.data.id}/decide`).send({ decision: 'APPROVE' })).status).toBe(200);
    const response = await download('monthly', { ym: YM, report: 'detailed', format: 'xlsx' });
    const book = await workbook(response);
    expect(book.worksheets.map((w) => w.name)).toEqual(['Attendance details', 'Month totals']);
    const sheet = book.getWorksheet('Attendance details');
    // A4 portrait: a label column and 16 date columns; each person is a block that grows down.
    expect(sheet.pageSetup).toMatchObject({ paperSize: 9, orientation: 'portrait', fitToWidth: 1 });
    expect(sheet.columnCount).toBe(17);
    // Blocks of 13 rows from row 7: name, totals, then two halves of date / status / in / out / OT.
    const block = (i) => 7 + i * 13;
    expect([0, 1, 2].map((i) => String(sheet.getRow(block(i)).getCell(1).value))).toEqual([expect.stringContaining('T001'), expect.stringContaining('T002'), expect.stringContaining('T003')]);
    expect(sheet.getRow(block(0) + 2).getCell(2).value).toBe('01\nSa');
    expect(sheet.getRow(block(0) + 7).getCell(2).value).toBe('17\nMo');
    expect([3, 4, 5, 6].map((o) => sheet.getRow(block(0) + o).getCell(1).value)).toEqual(['Status', 'In', 'Out', 'OT h']);
    // Day 3 (column 4): A punched in, never out.
    const cell = (person, row, day) => sheet.getRow(block(person) + (day <= 16 ? 3 : 8) + row).getCell((day <= 16 ? day : day - 16) + 1);
    expect(cell(0, 1, 3).value).toBe('09:00');
    expect(cell(0, 2, 3).value).toBe('Missing');
    expect(cell(0, 2, 3).fill.fgColor.argb).toBe('FFF0CF');
    // Day 4: B has no punch-in.
    expect(cell(1, 1, 4).value).toBe('Missing');
    expect(cell(1, 2, 4).value).toBe('17:30');
    // Day 5: C marked absent by HR — violet, with a note saying so; no times.
    expect(cell(2, 0, 5).value).toBe('A');
    expect(cell(2, 0, 5).fill.fgColor.argb).toBe('EEE8FA');
    expect(cell(2, 0, 5).note).toContain('Corrected by HR');
    expect(cell(2, 1, 5).value).toBeNull();
    // Day 6: approved paid leave.
    expect(cell(2, 0, 6).value).toBe('L');
    expect(cell(2, 0, 6).fill.fgColor.argb).toBe('E3EFFC');
    expect(cell(2, 0, 6).note).toContain('SL paid leave');
    // Sunday 2 August: a weekly off.
    expect(cell(0, 0, 2).value).toBe('WO');

    const totals = book.getWorksheet('Month totals');
    const totalCol = (label) => totals.getRow(6).values.findIndex((value) => value === label);
    expect(totals.getRow(6).getCell(totals.columnCount).value).toBe('Corrected days');
    const [a, , c] = [7, 8, 9].map((i) => totals.getRow(i));
    // A missing punch-out is a full day: nothing is lost.
    expect(a.getCell(totalCol('Final paid days')).value).toBe(31);
    expect(a.getCell(totalCol('Final LOP')).value).toBe(0);
    expect(a.getCell(totalCol('Working days')).value).toBe(25);
    expect(c.getCell(totalCol('Paid leave applied')).value).toBe(1);
    expect(c.getCell(totalCol('Final paid days')).value).toBe(30);
    expect(c.getCell(totalCol('Final LOP')).value).toBe(1);
    expect(c.getCell(totalCol('Corrected days')).value).toBe(1);
    expect(totals.getRow(10).getCell(2).value).toBe('TOTAL');
    expect(totals.getRow(10).getCell(totalCol('Final LOP')).value).toBe(1);
    expect(totals.getRow(10).getCell(totalCol('Corrected days')).value).toBe(1);
  });

  it('keeps future and non-employed dates clear instead of reporting them as absences', async () => {
    await prisma.employee.update({ where: { id: f.employees.C }, data: { joined_on: toDbDate(`${YM}-05`) } });
    const report = await buildMonthlyAttendanceReport(prisma, { ym: YM, report: 'detailed', q: 'Person C' }, `${YM}-10`);
    const person = report.rows[0];
    expect(person.details).toHaveLength(31);
    expect(person.details[0]).toMatchObject({ status: 'Not joined', in: '', out: '', lop: null });
    expect(person.details[10]).toMatchObject({ status: 'Future', in: '', out: '', lop: null, late_minutes: null });
    expect(person.summary.days).toBe(6);
    expect(person.summary.lop_days).toBe(0);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await renderAttendanceReport(report, 'xlsx'));
    const sheet = book.getWorksheet('Attendance details');
    // One person: the status row of the first half is row 10; day d is column d + 1.
    expect(sheet.getRow(10).getCell(2).value).toBe('–'); // 1 August: not joined yet
    expect(sheet.getRow(10).getCell(12).value).toBeNull(); // 11 August: in the future
    expect(sheet.getRow(11).getCell(12).value).toBeNull();
    expect(sheet.getRow(12).getCell(12).value).toBeNull();
  });

  it('exports a daily register with overnight times, missing-punch highlights and day-only totals', async () => {
    const date = `${YM}-03`;
    await mutatePunches(async (tx) => {
      await tx.punch.deleteMany({ where: { employee_id: f.employees.A, work_date: toDbDate(date), direction: 'OUT' } });
      await tx.punch.deleteMany({ where: { employee_id: f.employees.B, work_date: toDbDate(date) } });
      await tx.punch.createMany({ data: [punch(f.employees.B, 'IN', date, 1380), punch(f.employees.B, 'OUT', date, 1680)] });
      await tx.punch.deleteMany({ where: { employee_id: f.employees.C, work_date: toDbDate(date), direction: 'IN' } });
    });
    const report = await download('daily', { date, format: 'xlsx' });
    const sheet = (await workbook(report)).getWorksheet('Daily register');
    expect(sheet.getRow(7).getCell(col(sheet, 'Notes')).value).toContain('Missing punch-out');
    expect(sheet.getRow(8).getCell(col(sheet, 'OUT')).value).toBe('04:00 (+1d)');
    expect(sheet.getRow(9).getCell(col(sheet, 'Notes')).value).toContain('Missing punch-in');
    // 4 hours or more is a full day, and a missing punch is a full day too: nobody loses pay.
    // The 5-hour overnight day is 195 minutes short of 8 h 15 m (the 8 h 30 m shift less 15).
    expect(sheet.getRow(10).getCell(col(sheet, 'Final LOP')).value).toBe(0);
    expect(sheet.getRow(10).getCell(col(sheet, 'Late minutes')).value).toBe(195);
    const filtered = await download('daily', { date, format: 'xlsx', 'filter[view]': 'nopunch', 'filter[site]': f.siteId });
    const selected = (await workbook(filtered)).getWorksheet('Daily register');
    expect(selected.getRow(7).getCell(1).value).toBe('T001');
    expect(selected.getRow(8).getCell(1).value).toBe('T003');
    expect(selected.getRow(9).getCell(2).value).toBe('TOTAL');
  });

  it('produces real PDF pages with repeated headers and footers without extra blank pages', async () => {
    for (const [path, query, expectedPages] of [
      ['monthly', { ym: YM, report: 'summary', format: 'pdf' }, 1],
      ['monthly', { ym: YM, report: 'detailed', format: 'pdf' }, 1], // A4 portrait: three people's blocks fit one page.
      ['daily', { date: `${YM}-03`, format: 'pdf' }, 1],
    ]) {
      const response = await download(path, query);
      expect(response.headers['content-type']).toMatch(/application\/pdf/);
      expect(response.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(response.body.toString('latin1')).toContain('%%EOF');
      expect(pageCount(response.body)).toBe(expectedPages);
      const pdf = response.body.toString('latin1');
      expect(pdf).toMatch(/\/Title\s+\d+\s+0\s+R/);
      expect(pdf).toContain(`(${path === 'daily' ? 'Daily attendance register' : query.report === 'summary' ? 'Monthly attendance summary' : 'Monthly attendance details'} -`);
    }
    const detailed = await buildMonthlyAttendanceReport(prisma, { ym: YM, report: 'detailed' }, '2026-09-01');
    detailed.rows = Array.from({ length: 90 }, (_, i) => ({ ...detailed.rows[i % 3], employee: { ...detailed.rows[i % 3].employee, name: `Employee with a long name number ${i}` } }));
    detailed.kind = 'summary';
    const pages = await renderAttendanceReport(detailed, 'pdf');
    expect(pageCount(pages)).toBeGreaterThan(1);
  });
});
