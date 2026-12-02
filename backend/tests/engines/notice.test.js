import { describe, expect, it } from 'vitest';
import { computeNotice, computeSettlement, settlementTaxable } from '../../src/calculations/index.js';
import { noticeRulesSchema } from '@ajpwer/shared';
import { GRATUITY_RULES, R } from './fixtures.js';

// 30 days by default; Supervisor 60, Helper 15. A day is gross ÷ 30.
const RULES = noticeRulesSchema.parse({
  default_days: 30,
  by_designation: [
    { designation: 'Supervisor', days: 60 },
    { designation: 'Helper', days: 15 },
  ],
});
const notice = (over) => computeNotice({ reason: 'RESIGNATION', designation: 'Technician', notice_date: '2026-12-01', last_day: '2026-12-31', rules: RULES, ...over });

describe('Notice period', () => {
  it('resignation with full notice: nothing short', () => {
    expect(notice({})).toMatchObject({ direction: 'RECOVER', required_days: 30, served_days: 30, shortfall_days: 0, full_notice_last_day: '2026-12-31' });
  });

  it('resignation leaving early: the days short are recovered', () => {
    expect(notice({ last_day: '2026-12-16' })).toMatchObject({ direction: 'RECOVER', served_days: 15, shortfall_days: 15 });
  });

  it('the days follow the designation held when leaving, matched ignoring case; others take the default', () => {
    expect(notice({ designation: 'Supervisor' })).toMatchObject({ required_days: 60, served_days: 30, shortfall_days: 30, matched_designation: 'Supervisor' });
    expect(notice({ designation: ' helper ', last_day: '2026-12-10' })).toMatchObject({ required_days: 15, shortfall_days: 6 });
    expect(notice({ designation: 'Driver' })).toMatchObject({ required_days: 30, matched_designation: null });
  });

  it('absconding: no notice served, the full notice is recovered', () => {
    expect(notice({ reason: 'ABSCONDING', last_day: '2026-12-20' })).toMatchObject({ direction: 'RECOVER', served_days: 0, shortfall_days: 30 });
  });

  it('terminated by the company with immediate effect: the company pays the full notice', () => {
    expect(notice({ reason: 'TERMINATION', notice_date: '2026-12-10', last_day: '2026-12-10' })).toMatchObject({ direction: 'PAY', served_days: 0, shortfall_days: 30 });
  });

  it('terminated with some notice: the company pays the rest', () => {
    expect(notice({ reason: 'TERMINATION', last_day: '2026-12-16' })).toMatchObject({ direction: 'PAY', shortfall_days: 15 });
  });

  it('terminated for misconduct: nothing either way, unless the policy recovers it', () => {
    expect(notice({ reason: 'TERMINATION_MISCONDUCT', notice_date: '2026-12-10', last_day: '2026-12-10' })).toMatchObject({ direction: null });
    const strict = { ...RULES, recover_on_misconduct: true };
    expect(notice({ reason: 'TERMINATION_MISCONDUCT', notice_date: '2026-12-10', last_day: '2026-12-10', rules: strict })).toMatchObject({ direction: 'RECOVER', shortfall_days: 30 });
  });

  it('retirement, contract end and death: no notice', () => {
    for (const reason of ['RETIREMENT', 'CONTRACT_END', 'DEATH', 'OTHER']) expect(notice({ reason, last_day: '2026-12-05' }).direction).toBeNull();
  });

  it('counting from the day notice is given', () => {
    const sameDay = { ...RULES, counting: 'SAME_DAY' };
    expect(notice({ last_day: '2026-12-30', rules: sameDay })).toMatchObject({ served_days: 30, shortfall_days: 0, full_notice_last_day: '2026-12-30' });
  });

  it('unpaid absences in the notice are not served, when the policy says so', () => {
    expect(notice({ unpaid_absent_days: 4 })).toMatchObject({ shortfall_days: 0 });
    const strict = { ...RULES, unpaid_absence_not_served: true };
    expect(notice({ rules: strict, unpaid_absent_days: 4 })).toMatchObject({ served_days: 26, absent_days_not_served: 4, shortfall_days: 4 });
    // The company's own notice pay is never cut for the employee's absences.
    expect(notice({ reason: 'TERMINATION', last_day: '2026-12-16', rules: strict, unpaid_absent_days: 4 })).toMatchObject({ shortfall_days: 15 });
  });

  it('a policy without a designation list uses the default for everyone', () => {
    const plain = noticeRulesSchema.parse({ default_days: 45 });
    expect(plain).toMatchObject({ base: 'GROSS', divisor: 30, counting: 'NEXT_DAY', recover_on_resignation: true, pay_on_termination: true, recover_on_misconduct: false });
    expect(notice({ rules: plain }).required_days).toBe(45);
    expect(() => noticeRulesSchema.parse({ default_days: 30, by_designation: [{ designation: 'Helper', days: 15 }, { designation: 'helper', days: 20 }] })).toThrow(/once/);
  });
});

const base = {
  employee: { joined_on: '2024-01-01', last_day: '2026-12-16', has_bank_account: true },
  monthly_gross: R(30000),
  gratuity_rules: GRATUITY_RULES,
  gratuity_wages: R(15000),
  final_month: { gross: R(15000), reimbursements: 0, statutory: R(1800), statutory_lines: [{ code: 'PF', name: 'Provident fund', amount: R(1800) }] },
  final_month_attendance_submitted: true,
  leave_payout: [],
  pending_reimbursements: 0,
  loans_outstanding: [],
  advances_outstanding: [],
  notice_rules: RULES,
  notice_base: 'GROSS',
  notice_wages: R(30000),
  notice_divisor: 30,
};

describe('Notice in the F&F', () => {
  it('a resignation 15 days short deducts 15 days of gross ÷ 30', () => {
    const s = computeSettlement({ ...base, exit_reason: 'RESIGNATION', notice: notice({ last_day: '2026-12-16' }) });
    const line = s.deductions.find((l) => l.code === 'NOTICE_RECOVERY');
    expect(line).toMatchObject({ name: 'Notice period shortfall', days: 15, amount: R(15000), switchable: true });
    expect(line.detail).toMatch(/Technician \(default\): 30 days' notice; 15 served/);
    expect(s.net).toBe(R(15000) - R(1800) - R(15000));
  });

  it('HR waives part (10 of 15 days) or all of it, with a reason', () => {
    const partly = computeSettlement({ ...base, exit_reason: 'RESIGNATION', notice: notice({ last_day: '2026-12-16' }), adjustments: { days: { NOTICE_RECOVERY: { days: 5, reason: 'Good record; 10 days waived' } } } });
    expect(partly.deductions.find((l) => l.code === 'NOTICE_RECOVERY')).toMatchObject({ days: 5, computed_days: 15, amount: R(5000), days_reason: 'Good record; 10 days waived' });
    const fully = computeSettlement({ ...base, exit_reason: 'RESIGNATION', notice: notice({ last_day: '2026-12-16' }), adjustments: { excluded: { NOTICE_RECOVERY: { reason: 'Released early by the company' } } } });
    expect(fully.deductions.find((l) => l.code === 'NOTICE_RECOVERY')).toMatchObject({ excluded: true, excluded_reason: 'Released early by the company' });
    expect(fully.net).toBe(R(15000) - R(1800));
  });

  it('a termination by the company pays the notice not given, and it is taxable', () => {
    const s = computeSettlement({ ...base, exit_reason: 'TERMINATION', notice: notice({ reason: 'TERMINATION', notice_date: '2026-12-16', last_day: '2026-12-16' }) });
    const line = s.earnings.find((l) => l.code === 'NOTICE_PAY');
    expect(line).toMatchObject({ name: 'Notice pay in lieu of notice', days: 30, amount: R(30000) });
    expect(settlementTaxable(s.earnings, R(12000)).added).toBe(R(30000));
  });

  it('full notice served, misconduct, or no policy: no notice line (no policy is flagged)', () => {
    expect(computeSettlement({ ...base, exit_reason: 'RESIGNATION', notice: notice({}) }).deductions.some((l) => l.code === 'NOTICE_RECOVERY')).toBe(false);
    const misconduct = computeSettlement({ ...base, exit_reason: 'TERMINATION_MISCONDUCT', notice: notice({ reason: 'TERMINATION_MISCONDUCT' }) });
    expect([...misconduct.earnings, ...misconduct.deductions].some((l) => /^NOTICE_/.test(l.code))).toBe(false);
    const none = computeSettlement({ ...base, exit_reason: 'RESIGNATION', notice: null, notice_rules: null });
    expect(none.clearance.find((c) => c.code === 'NO_NOTICE_POLICY')).toMatchObject({ severity: 'WARNING' });
  });
});
