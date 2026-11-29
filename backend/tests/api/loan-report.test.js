import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/db.js';
import { buildFixture, R, runAndWait, submitSteps } from './fixture.js';

// Person C: a ₹9,000 loan from us over 3 months and a ₹4,000 advance from a client at ₹2,000 a
// month, both from August. August is paid; September is generated.
let f;
let loanId;
let advanceId;
beforeAll(async () => {
  f = await buildFixture();
  const loan = await f.agent.post('/api/v1/loans').send({ employee_id: f.employees.C, loan_type: 'Personal', principal: R(9000), months: 3, started_on: '2026-08-01' });
  expect(loan.status, JSON.stringify(loan.body)).toBe(201);
  loanId = loan.body.data.id;
  const adv = await f.agent.post('/api/v1/advances').send({ employee_id: f.employees.C, amount: R(4000), instalment: R(2000), reason: 'Festival', granted_on: '2026-08-01', lender: 'CLIENT', lender_name: 'Tulfa Industries' });
  expect(adv.status, JSON.stringify(adv.body)).toBe(201);
  advanceId = adv.body.data.id;
  await submitSteps(f.agent, '2026-08', 6);
  expect((await runAndWait(f.agent, '2026-08')).status).toBe('DONE');
  expect((await f.agent.post('/api/v1/payroll/periods/2026-08/lock')).status).toBe(200);
  expect((await f.agent.post('/api/v1/payroll/periods/2026-08/mark-paid').set('Idempotency-Key', 'loan-report-aug').send({ payment_ref: 'NEFT-AUG' })).status).toBe(200);
  await submitSteps(f.agent, '2026-09', 6);
  expect((await runAndWait(f.agent, '2026-09')).status).toBe('DONE');
});
afterAll(async () => { await prisma.$disconnect(); });

const monthly = async (ym, extra = {}) => {
  const r = await f.agent.get(`/api/v1/payroll/periods/${ym}/report/loans`).query(extra);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.data;
};
const period = async (from, to, extra = {}) => {
  const r = await f.agent.get('/api/v1/reports/period/loans').query({ from, to, ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.data;
};
const row = (rep, id) => rep.rows.find((x) => x.ref === id);
/** What September's payslip actually took for a loan or advance (the recovery cap can hold some back). */
const septemberTook = async (refId) => {
  const slip = await prisma.payslip.findFirstOrThrow({ where: { employee_id: f.employees.C, period: { period_ym: '2026-09' } } });
  return slip.meta.recovery.items.find((i) => i.ref_id === refId)?.recovered ?? 0;
};

describe('Loans and advances report', () => {
  it('a month shows what was recovered before it, in it, till date and what is pending', async () => {
    const aug = await monthly('2026-08');
    expect(row(aug, loanId)).toMatchObject({ kind: 'Loan', lender: 'Us', amount: R(9000), before: 0, during: R(3000), to_date: R(3000), pending: R(6000), status: 'Recovering' });
    expect(row(aug, advanceId)).toMatchObject({ kind: 'Advance', lender: 'Tulfa Industries', before: 0, during: R(2000), to_date: R(2000), pending: R(2000) });

    const sep = await monthly('2026-09');
    const [loanSep, advSep] = [await septemberTook(loanId), await septemberTook(advanceId)];
    expect(loanSep + advSep).toBeGreaterThan(0);
    expect(row(sep, loanId)).toMatchObject({ before: R(3000), during: loanSep, to_date: R(3000) + loanSep, pending: R(6000) - loanSep });
    expect(row(sep, advanceId)).toMatchObject({ before: R(2000), during: advSep, to_date: R(2000) + advSep, pending: R(2000) - advSep });
    expect(sep.totals).toMatchObject({ during: loanSep + advSep, to_date: R(5000) + loanSep + advSep, pending: R(8000) - loanSep - advSep });
    expect(sep.notes.join(' ')).toMatch(/not locked/);
  });

  it('a period adds up the months: given and recovered in the period, till date and pending', async () => {
    const both = await period('2026-08', '2026-09');
    const loanSep = await septemberTook(loanId);
    expect(row(both, loanId)).toMatchObject({ lent_in_period: R(9000), before: 0, during: R(3000) + loanSep, to_date: R(3000) + loanSep, pending: R(6000) - loanSep });
    const sep = await period('2026-09', '2026-09');
    expect(row(sep, loanId)).toMatchObject({ lent_in_period: 0, before: R(3000), during: loanSep });
    // Each month's recovery adds up to the period's.
    const [a, s] = [await monthly('2026-08'), await monthly('2026-09')];
    expect(both.totals.during).toBe(a.totals.during + s.totals.during);
  });

  it('splits by who lent and filters by lender', async () => {
    const both = await period('2026-08', '2026-09');
    const [loanSep, advSep] = [await septemberTook(loanId), await septemberTook(advanceId)];
    expect(both.extra.by_lender).toEqual([
      expect.objectContaining({ lender: 'Us', lender_type: 'OURS', during: R(3000) + loanSep, pending: R(6000) - loanSep }),
      expect.objectContaining({ lender: 'Tulfa Industries', lender_type: 'CLIENT', during: R(2000) + advSep, pending: R(2000) - advSep }),
    ]);
    expect((await period('2026-08', '2026-09', { lender: 'CLIENT' })).rows.map((x) => x.ref)).toEqual([advanceId]);
    expect((await period('2026-08', '2026-09', { lender: 'CLIENT', lender_name: 'tulfa industries' })).rows.map((x) => x.ref)).toEqual([advanceId]);
    expect((await monthly('2026-09', { lender: 'OURS' })).rows.map((x) => x.ref)).toEqual([loanId]);
  });

  it('exports to a spreadsheet with the totals', async () => {
    const r = await f.agent.get('/api/v1/reports/period/loans').query({ from: '2026-08', to: '2026-09', format: 'csv' });
    expect(r.status).toBe(200);
    expect(r.text).toMatch(/Recovered till date/);
    expect(r.text).toMatch(/Tulfa Industries/);
  });
});
