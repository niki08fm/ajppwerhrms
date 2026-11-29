import { companyOf, formatYearMonth, lastOfMonth, ymOf } from '@ajpwer/shared';
import { fromDbDate, n, toDbDate } from '../utils/dbDates.js';

/*
 * The loans and advances report, for one month or a run of months.
 *
 * Each loan or advance is one row:
 *  - Recovered before: what had been recovered before the first month.
 *  - Recovered in the month (or period): payroll recoveries in those months, and any balance a
 *    final settlement in those months took.
 *  - Recovered till date: everything recovered up to the end of the last month.
 *  - Pending: the amount still to recover after the last month.
 *
 * Recoveries come from each month's payslips (the amount actually taken after the recovery
 * cap). A month generated but not yet locked counts too, marked as provisional in the notes.
 * Anything recorded as recovered on the loan outside payroll is counted as recovered before
 * the first payroll month.
 *
 * Filters: company, the people in scope (department or site), and who lent: us, the clients, or
 * one named client.
 */

const KIND = { LOAN: 'Loan', ADVANCE: 'Advance' };

/** Recoveries by loan or advance id, by month: payslips, then final settlements. */
async function recoveriesByMonth(db) {
  // Every month, later ones included: what was recovered outside payroll is the loan's total less all paid payroll recoveries.
  const periods = await db.payrollPeriod.findMany({
    where: { deleted_at: null, state: { not: 'DRAFT' } },
    select: { id: true, period_ym: true, state: true, settlement_ids: true },
  });
  const byRef = new Map(); // ref id -> Map(ym -> { payroll, settlement, paid })
  const bump = (ref, ym, field, amount, paid) => {
    if (!byRef.has(ref)) byRef.set(ref, new Map());
    const m = byRef.get(ref);
    const cur = m.get(ym) ?? { payroll: 0, settlement: 0, paid: false };
    cur[field] += amount;
    cur.paid ||= paid;
    m.set(ym, cur);
  };
  if (!periods.length) return { byRef, periods };
  const ymOfPeriod = new Map(periods.map((p) => [p.id, p]));
  const slips = await db.payslip.findMany({ where: { period_id: { in: periods.map((p) => p.id) } }, select: { period_id: true, meta: true } });
  for (const s of slips) {
    const p = ymOfPeriod.get(s.period_id);
    for (const it of s.meta?.recovery?.items ?? []) {
      if (!it.ref_id || !(it.recovered > 0)) continue;
      bump(it.ref_id, p.period_ym, 'payroll', it.recovered, p.state === 'PAID');
    }
  }
  const settlementIds = periods.flatMap((p) => p.settlement_ids);
  if (settlementIds.length) {
    const settlements = await db.settlement.findMany({ where: { id: { in: settlementIds } }, select: { id: true, deductions: true } });
    const periodOf = new Map(periods.flatMap((p) => p.settlement_ids.map((id) => [id, p])));
    for (const st of settlements) {
      const p = periodOf.get(st.id);
      for (const d of Array.isArray(st.deductions) ? st.deductions : []) {
        if (d.excluded || typeof d.code !== 'string') continue;
        const [type, ref] = d.code.split(':');
        if ((type === 'LOAN' || type === 'ADVANCE') && ref) bump(ref, p.period_ym, 'settlement', n(d.amount), p.state === 'PAID');
      }
    }
  }
  return { byRef, periods };
}

/** Whether a loan's lender passes the filter: OURS, CLIENT, or one client's name. */
function lenderMatches(row, lender, lenderName) {
  if (!lender) return true;
  if (lender === 'OURS') return row.lender === 'OURS';
  if (row.lender !== 'CLIENT') return false;
  return !lenderName || (row.lender_name ?? '').trim().toLowerCase() === lenderName.trim().toLowerCase();
}

/**
 * The report rows and totals for `from`–`to` (YYYY-MM; the same month for a monthly report).
 * opts: { company, ids (Set of employee ids in scope, or null), lender, lender_name }.
 */
export async function loanReport(db, from, to, opts = {}) {
  const end = toDbDate(lastOfMonth(to));
  const include = { employee: { select: { id: true, code: true, name: true } } };
  const [loans, advances, { byRef, periods }] = await Promise.all([
    db.loan.findMany({ where: { deleted_at: null, started_on: { lte: end } }, include }),
    db.advance.findMany({ where: { deleted_at: null, granted_on: { lte: end } }, include: { ...include, type: { select: { name: true } } } }),
    recoveriesByMonth(db),
  ]);
  const records = [
    ...loans.map((l) => ({ id: l.id, type: 'LOAN', employee: l.employee, detail: l.loan_type, amount: n(l.principal), on: fromDbDate(l.started_on), recovered_total: n(l.recovered), status: l.status, lender: l.lender, lender_name: l.lender_name, instalment: n(l.emi) })),
    ...advances.map((a) => ({ id: a.id, type: 'ADVANCE', employee: a.employee, detail: a.type?.name ? `${a.type.name} · ${a.reason}` : a.reason, amount: n(a.amount), on: fromDbDate(a.granted_on), recovered_total: n(a.recovered), status: a.status, lender: a.lender, lender_name: a.lender_name, instalment: n(a.instalment) })),
  ].filter((r) => (!opts.company || companyOf(r.employee.code) === opts.company) && (!opts.ids || opts.ids.has(r.employee.id)) && lenderMatches(r, opts.lender, opts.lender_name));

  const single = from === to;
  const rows = [];
  for (const r of records) {
    const months = byRef.get(r.id) ?? new Map();
    // Recorded on the loan outside payroll (e.g. before this system): counted as recovered first.
    const paidPayroll = [...months.values()].reduce((a, m) => a + (m.paid ? m.payroll : 0), 0);
    const outside = Math.max(0, r.recovered_total - paidPayroll);
    let before = outside;
    let during = 0;
    let settled = 0;
    for (const [ym, m] of months) {
      if (ym < from) before += m.payroll + m.settlement;
      else if (ym <= to) {
        during += m.payroll + m.settlement;
        settled += m.settlement;
      }
    }
    before = Math.min(before, r.amount);
    during = Math.min(during, r.amount - before);
    const toDate = before + during;
    const pending = Math.max(0, r.amount - toDate);
    const grantedIn = ymOf(r.on) >= from;
    // Leave out what was fully recovered before the window and had nothing in it.
    if (!grantedIn && before >= r.amount && during === 0) continue;
    rows.push({
      code: r.employee.code,
      name: r.employee.name,
      employee_id: r.employee.id,
      ref: r.id,
      kind: KIND[r.type],
      detail: r.detail,
      lender: r.lender === 'CLIENT' ? r.lender_name : 'Us',
      lender_type: r.lender,
      granted_on: r.on,
      amount: r.amount,
      lent_in_period: grantedIn ? r.amount : 0,
      instalment: r.instalment,
      before,
      during,
      settled,
      to_date: toDate,
      pending,
      status: pending === 0 ? 'Recovered' : r.status === 'CLOSED' ? 'Closed' : 'Recovering',
    });
  }
  rows.sort((a, b) => a.code.localeCompare(b.code) || a.granted_on.localeCompare(b.granted_on));

  const inWindow = periods.filter((p) => p.period_ym >= from && p.period_ym <= to);
  const label = single ? formatYearMonth(from) : `${formatYearMonth(from)} to ${formatYearMonth(to)}`;
  const columns = [
    { key: 'code', label: 'Code', mono: true },
    { key: 'name', label: 'Name' },
    { key: 'kind', label: 'Type' },
    { key: 'detail', label: 'Detail' },
    { key: 'lender', label: 'Lent by' },
    { key: 'granted_on', label: 'Given on' },
    { key: 'amount', label: 'Amount', money: true },
    ...(single ? [] : [{ key: 'lent_in_period', label: 'Given in period', money: true }]),
    { key: 'before', label: single ? 'Recovered before this month' : 'Recovered before period', money: true },
    { key: 'during', label: single ? 'Recovered this month' : 'Recovered in period', money: true },
    { key: 'to_date', label: 'Recovered till date', money: true },
    { key: 'pending', label: 'Pending', money: true },
    { key: 'status', label: 'Status' },
  ];
  const sum = (k, list = rows) => list.reduce((a, x) => a + x[k], 0);
  const totals = { code: '', name: `TOTAL (${rows.length})` };
  for (const c of columns) if (c.money) totals[c.key] = sum(c.key);

  // By lender: us and each client.
  const groups = new Map();
  for (const x of rows) {
    const key = x.lender_type === 'CLIENT' ? `CLIENT:${x.lender}` : 'OURS';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(x);
  }
  const by_lender = [...groups].map(([key, list]) => ({
    lender: key === 'OURS' ? 'Us' : key.slice('CLIENT:'.length),
    lender_type: key === 'OURS' ? 'OURS' : 'CLIENT',
    count: list.length,
    amount: sum('amount', list),
    lent_in_period: sum('lent_in_period', list),
    before: sum('before', list),
    during: sum('during', list),
    to_date: sum('to_date', list),
    pending: sum('pending', list),
  })).sort((a, b) => (a.lender_type === b.lender_type ? a.lender.localeCompare(b.lender) : a.lender_type === 'OURS' ? -1 : 1));

  const provisional = inWindow.filter((p) => p.state === 'RUN').map((p) => p.period_ym);
  const notes = [
    provisional.length ? `${provisional.map(formatYearMonth).join(', ')} ${provisional.length === 1 ? 'is' : 'are'} generated but not locked; its recoveries can still change.` : null,
    rows.some((x) => x.settled > 0) ? 'Includes balances taken in a final settlement.' : null,
  ].filter(Boolean);
  return { columns, rows, totals, notes, label, extra: { by_lender, months_run: inWindow.length } };
}
