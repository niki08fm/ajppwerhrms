import { addDays, addMonths, formatINR, lastOfMonth, STEP, ymOf } from '@ajpwer/shared';
import { baseMonthly, computeAnnualTax, computeNotice, computeSettlement, expandStructure, pickPolicy, settlementTaxable } from '../calculations/index.js';
import { fromDbDate, n } from '../utils/dbDates.js';
import { AppError } from '../utils/errors.js';
import { computeMonths } from './attendance.service.js';
import { currentSettlement, exitChecklist } from './exit.service.js';
import { computePayslip } from './payslip.service.js';
import { payContext } from './payroll.service.js';
import { payGroupRules, salaryOn, structureComponents } from './rules.service.js';
import { ctcBasisOf } from './salary.service.js';

/**
 * Full and final settlement, computed live while the person is leaving and frozen
 * when paid with a payroll run (or that run records it as paid separately).
 */
export async function computeSettlementFor(db, employeeId, opts = {}) {
  const e = await db.employee.findUniqueOrThrow({ where: { id: employeeId }, include: { statutory: true, identity: true } });
  const lastDay = fromDbDate(e.last_day);
  if (!lastDay) throw new AppError('VALIDATION', `${e.name} has no last working day recorded. Record the resignation first.`, 409);
  const ym = ymOf(lastDay);
  const salary = await salaryOn(db, e.id, lastDay);
  if (!salary) throw new AppError('VALIDATION', `${e.name} has no salary on their last day.`, 409);
  const components = await structureComponents(db, salary.structure_id, lastDay);
  const ctx = await payContext(db, ym);
  if (!e.statutory) throw new AppError('VALIDATION', `${e.name} (${e.code}) has no statutory setup.`, 409);
  const full = expandStructure(components, salary.monthly_gross, ctcBasisOf(salary, components, e.statutory, ctx.rates));
  // Gratuity and the notice period follow the pay group's policies in force on the last day.
  const groupPolicies = (await payGroupRules(db, e.pay_group_id)).policies;
  const gratuityRules = pickPolicy(groupPolicies, 'GRATUITY', lastDay)?.rules ?? null;
  const noticeRules = pickPolicy(groupPolicies, 'NOTICE_PERIOD', lastDay)?.rules ?? null;

  // The checklist, HR's adjustments so far, and how it is paid.
  const checklist = await exitChecklist(db, e.id);
  const stored = await currentSettlement(db, e.id);
  const adjustments = stored?.adjustments ?? {};
  const paidSeparately = opts.paidSeparately ?? !!stored?.paid_separately;
  // Salary held and not yet paid goes with the F&F.
  const held = await db.heldPay.findMany({ where: { employee_id: e.id, state: 'HELD' }, include: { hold: { select: { reason: true } } }, orderBy: { period_ym: 'asc' } });

  const months = await computeMonths(db, [e], ym);
  const payslip = await computePayslip(db, e, ym, months.get(e.id), ctx, null);
  const statutoryCodes = ['PF', 'VPF', 'ESI', 'PT', 'TDS'];
  const statutoryLines = payslip.result.lines.filter((l) => l.kind === 'DEDUCTION' && statutoryCodes.includes(l.code));

  // Leave left after the final month, for each type its policy pays out on exit.
  const leavePayout = (months.get(e.id).result.leave?.types ?? [])
    .filter((t) => t.on_exit === 'ENCASH' && t.closing > 0)
    .map((t) => ({ code: t.code, name: t.name, days: t.closing, wages: baseMonthly(t.encash_base, full), base: t.encash_base, divisor: t.encash_divisor }));

  const [loans, advances, period] = await Promise.all([
    db.loan.findMany({ where: { employee_id: e.id, status: 'ACTIVE', deleted_at: null } }),
    db.advance.findMany({ where: { employee_id: e.id, status: 'ACTIVE', deleted_at: null } }),
    db.payrollPeriod.findUnique({ where: { period_ym: ym } }),
  ]);
  const submitted = opts.attendanceSubmitted ?? (!!period && (period.steps_submitted.includes(STEP.ATTENDANCE) || period.state !== 'DRAFT'));

  // The notice: by the designation held when leaving. Unpaid absences inside it, if the policy
  // does not count them as served, come from each month's attendance.
  const exitReason = e.exit_reason ?? 'RESIGNATION';
  const noticeDate = fromDbDate(e.resigned_on);
  let unpaidAbsent = 0;
  if (noticeRules?.unpaid_absence_not_served && noticeDate && noticeDate < lastDay) {
    const from = noticeRules.counting === 'SAME_DAY' ? noticeDate : addDays(noticeDate, 1);
    for (let m = ymOf(from); m <= ym; m = addMonths(m, 1)) {
      const month = m === ym ? months : await computeMonths(db, [e], m);
      for (const d of month.get(e.id)?.result.days ?? []) {
        if (d.date >= from && d.date <= lastDay && d.status === 'ABSENT' && !(d.day_value > 0)) unpaidAbsent += 1;
      }
    }
  }
  const notice = noticeRules ? computeNotice({ reason: exitReason, designation: e.designation, notice_date: noticeDate, last_day: lastDay, rules: noticeRules, unpaid_absent_days: unpaidAbsent }) : null;

  const settlementInput = {
    employee: {
      joined_on: fromDbDate(e.joined_on),
      last_day: lastDay,
      has_bank_account: !!(e.identity?.bank_account_enc && e.identity.bank_ifsc),
    },
    monthly_gross: salary.monthly_gross,
    gratuity_rules: gratuityRules,
    gratuity_wages: gratuityRules ? baseMonthly(gratuityRules.base, full) : 0,
    final_month: {
      gross: payslip.result.gross,
      reimbursements: payslip.result.reimbursements,
      statutory: statutoryLines.reduce((s, l) => s + l.amount, 0),
      statutory_lines: statutoryLines.map((l) => ({ code: l.code, name: l.name, amount: l.amount })),
    },
    final_month_attendance_submitted: submitted,
    leave_payout: leavePayout,
    exit_reason: exitReason,
    notice,
    notice_rules: noticeRules,
    notice_base: noticeRules?.base ?? 'GROSS',
    notice_wages: noticeRules ? baseMonthly(noticeRules.base, full) : 0,
    notice_divisor: noticeRules?.divisor ?? 30,
    held_pay: held.map((h) => ({ id: h.id, period_ym: h.period_ym, amount: n(h.amount), reason: h.hold.reason })),
    paid_separately: paidSeparately,
    adjustments,
    checklist_open: checklist.filter((t) => t.required && !t.done_at),
    pending_reimbursements: 0,
    loans_outstanding: loans.map((l) => ({ id: l.id, label: l.loan_type, amount: n(l.principal) - n(l.recovered) })),
    advances_outstanding: advances.map((a) => ({ id: a.id, label: a.reason, amount: n(a.amount) - n(a.recovered) })),
  };
  // Tax on the settlement's taxable payments: the extra tax they add to the final
  // month's projection for the year, deducted in full.
  const first = computeSettlement(settlementInput);
  const taxable = settlementTaxable(first.earnings, full.basic);
  let settlement_tds = null;
  const tds = payslip.result.tds;
  if (taxable.total > 0 && tds?.income) {
    const regime = ctx.regimes[payslip.regime];
    const decl = { decl_80c: n(e.statutory.decl_80c), decl_80d: n(e.statutory.decl_80d), decl_rent_monthly: n(e.statutory.decl_rent_monthly), decl_metro: e.statutory.decl_metro };
    const opts = { no_pan: tds.no_pan };
    const before = computeAnnualTax(tds.income, decl, regime, opts).total;
    const after = computeAnnualTax({ ...tds.income, gross: tds.income.gross + taxable.total }, decl, regime, opts).total;
    const amount = Math.max(0, after - before);
    const parts = [taxable.added && `HR-added earnings ${formatINR(taxable.added)}`, taxable.gratuity && `gratuity above the exemption ${formatINR(taxable.gratuity)}`, taxable.leave && `leave encashment above the exemption ${formatINR(taxable.leave)}`].filter(Boolean);
    settlement_tds = { amount, taxable: taxable.total, detail: `Extra tax on ${parts.join(', ')}` };
  }
  const result = settlement_tds ? computeSettlement({ ...settlementInput, settlement_tds }) : first;
  return { result, ym, last_day: lastDay, checklist, adjustments, held };
}

/** Create or refresh the open settlement row for someone leaving. */
export async function upsertSettlement(db, employeeId) {
  const { result, last_day } = await computeSettlementFor(db, employeeId);
  const existing = await db.settlement.findFirst({ where: { employee_id: employeeId, deleted_at: null, state: { not: 'PAID' } } });
  // HR's adjustments live on the row and are never overwritten here.
  const data = {
    last_day: new Date(`${last_day}T00:00:00Z`),
    earnings: JSON.parse(JSON.stringify(result.earnings)),
    deductions: JSON.parse(JSON.stringify(result.deductions)),
    total_earnings: BigInt(result.total_earnings),
    total_deductions: BigInt(result.total_deductions),
    net: BigInt(result.net),
    clearance: JSON.parse(JSON.stringify(result.clearance)),
  };
  if (existing) return db.settlement.update({ where: { id: existing.id }, data });
  return db.settlement.create({ data: { employee_id: employeeId, ...data } });
}

export const monthOfLastDay = (d) => lastOfMonth(ymOf(d));

/**
 * The notice an exit would carry, before it is recorded: for the exit form. Unpaid absences
 * inside the notice are not known yet, so they are not counted here; the F&F counts them.
 */
export async function noticePreview(db, employeeId, { reason, notice_date: noticeDate, last_day: lastDay }) {
  const e = await db.employee.findUniqueOrThrow({ where: { id: employeeId }, include: { statutory: true } });
  const date = lastDay ?? noticeDate;
  const rules = pickPolicy((await payGroupRules(db, e.pay_group_id)).policies, 'NOTICE_PERIOD', date)?.rules ?? null;
  if (!rules) return { policy: false, designation: e.designation };
  const notice = computeNotice({ reason, designation: e.designation, notice_date: noticeDate, last_day: lastDay ?? noticeDate, rules });
  const salary = await salaryOn(db, e.id, date);
  let day = 0;
  let wages = 0;
  if (salary && e.statutory) {
    const components = await structureComponents(db, salary.structure_id, date);
    const ctx = await payContext(db, ymOf(date));
    const full = expandStructure(components, salary.monthly_gross, ctcBasisOf(salary, components, e.statutory, ctx.rates));
    wages = baseMonthly(rules.base, full);
    day = Math.round(wages / rules.divisor);
  }
  return {
    policy: true,
    designation: e.designation,
    ...notice,
    day_amount: day,
    // The same sum as the F&F line: wages × days ÷ divisor.
    amount: notice.direction && notice.shortfall_days > 0 ? Math.round((wages * notice.shortfall_days) / rules.divisor) : 0,
    base: rules.base,
    divisor: rules.divisor,
  };
}
