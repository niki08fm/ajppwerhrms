import crypto from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/db.js';
import { toDbDate } from '../../src/utils/dbDates.js';
import { buildFixture, R } from './fixture.js';

// Person B earns ₹24,000 gross: a day of notice is ₹800 (gross ÷ 30).
let f;
afterAll(async () => { await prisma.$disconnect(); });
beforeEach(async () => {
  f = await buildFixture();
  const policy = await prisma.policy.create({
    data: {
      policy_key: crypto.randomUUID(), kind: 'NOTICE_PERIOD', name: 'Notice period', version: 1, valid_from: toDbDate('2025-04-01'),
      rules: { default_days: 30, by_designation: [{ designation: 'Supervisor', days: 60 }], base: 'GROSS', divisor: 30, counting: 'NEXT_DAY', unpaid_absence_not_served: false, recover_on_resignation: true, recover_on_absconding: true, pay_on_termination: true, recover_on_misconduct: false },
    },
  });
  await prisma.payGroupPolicy.create({ data: { pay_group_id: f.payGroupId, policy_id: policy.id } });
});

const B = () => f.employees.B;
const fnf = async () => (await f.agent.get(`/api/v1/settlements/${B()}`)).body.data;
const lineOf = (s, code) => [...(s.result?.earnings ?? s.settlement.earnings), ...(s.result?.deductions ?? s.settlement.deductions)].find((l) => l.code === code);

describe('Notice period at exit', () => {
  it('the exit form previews it; a short resignation is recovered on the F&F and can be waived in part or in full', async () => {
    const preview = await f.agent.get(`/api/v1/employees/${B()}/notice-preview`).query({ reason: 'RESIGNATION', notice_date: '2026-08-01', last_day: '2026-08-16' });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.data).toMatchObject({ policy: true, direction: 'RECOVER', required_days: 30, served_days: 15, shortfall_days: 15, full_notice_last_day: '2026-08-31', day_amount: R(800), amount: R(12000) });

    expect((await f.agent.post(`/api/v1/employees/${B()}/resign`).send({ resigned_on: '2026-08-01', last_day: '2026-08-16', exit_reason: 'RESIGNATION' })).status).toBe(200);
    expect(lineOf(await fnf(), 'NOTICE_RECOVERY')).toMatchObject({ days: 15, amount: R(12000) });
    const exit = (await f.agent.get(`/api/v1/employees/${B()}/exit`)).body.data;
    expect(exit.notice).toMatchObject({ shortfall_days: 15 });
    expect(exit.notice_line).toMatchObject({ code: 'NOTICE_RECOVERY', amount: R(12000) });

    // Waive 10 of the 15 days.
    const partly = await f.agent.post(`/api/v1/settlements/${B()}/adjust`).send({ action: 'SET_DAYS', code: 'NOTICE_RECOVERY', days: 5, reason: 'Good record; 10 days waived by HR' });
    expect(partly.status, JSON.stringify(partly.body)).toBe(200);
    expect(lineOf(await fnf(), 'NOTICE_RECOVERY')).toMatchObject({ days: 5, computed_days: 15, amount: R(4000) });
    // Waive it all.
    expect((await f.agent.post(`/api/v1/settlements/${B()}/adjust`).send({ action: 'EXCLUDE', code: 'NOTICE_RECOVERY', reason: 'Released early by the company' })).status).toBe(200);
    expect(lineOf(await fnf(), 'NOTICE_RECOVERY')).toMatchObject({ excluded: true, excluded_reason: 'Released early by the company' });
  });

  it('a supervisor needs 60 days; a termination with immediate effect is paid notice; misconduct carries none', async () => {
    await prisma.employee.update({ where: { id: B() }, data: { designation: 'Supervisor' } });
    const sup = await f.agent.get(`/api/v1/employees/${B()}/notice-preview`).query({ reason: 'RESIGNATION', notice_date: '2026-08-01', last_day: '2026-08-31' });
    expect(sup.body.data).toMatchObject({ required_days: 60, shortfall_days: 30, amount: R(24000) });

    expect((await f.agent.post(`/api/v1/employees/${B()}/resign`).send({ resigned_on: '2026-08-20', last_day: '2026-08-20', exit_reason: 'TERMINATION' })).status).toBe(200);
    expect(lineOf(await fnf(), 'NOTICE_PAY')).toMatchObject({ days: 60, amount: R(48000) });

    expect((await f.agent.patch(`/api/v1/employees/${B()}/exit`).send({ resigned_on: '2026-08-20', last_day: '2026-08-20', exit_reason: 'TERMINATION_MISCONDUCT' })).status).toBe(200);
    const s = await fnf();
    expect(lineOf(s, 'NOTICE_PAY')).toBeUndefined();
    expect(lineOf(s, 'NOTICE_RECOVERY')).toBeUndefined();
  });
});
