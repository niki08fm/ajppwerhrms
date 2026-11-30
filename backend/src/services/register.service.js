import { dayName, istMidnight, attendanceRulesFor } from '@ajpwer/shared';
import { computeDay, resolvePolicies, shiftEndOnWorkDate } from '../calculations/index.js';
import { fromDbDate, toDbDate } from '../utils/dbDates.js';
import { toEnginePunch, travelMinutes } from './attendance.service.js';
import { holidaysBetween, payGroupRulesCache } from './rules.service.js';
import { pickPolicy } from '../calculations/index.js';
import { requiredShiftMinutes, shiftShortfall } from './attendance-summary.service.js';

/** HR's in and out as the day's only punches, so a corrected day is judged exactly as punches would be. */
function hrPunches(date, t) {
  const midnight = istMidnight(date).getTime();
  return [
    { id: 'hr-in', at: midnight + t.in_min * 60_000, work_date: date, direction: 'IN', site_id: null, method: 'HR' },
    { id: 'hr-out', at: midnight + t.out_min * 60_000, work_date: date, direction: 'OUT', site_id: null, method: 'HR' },
  ];
}

/**
 * The attendance register for one date: everyone in employment, their punches
 * paired and classified, with any override layered on top. With `opts.times`
 * ({ in_min, out_min }) the day is worked out from those times instead of the
 * punches, as HR's correction would make it.
 */
export async function dayRegister(db, date, employeeIds, today, opts = {}) {
  const d = toDbDate(date);
  const employees = opts.loaded ? opts.loaded.employees.filter((e) => fromDbDate(e.joined_on) <= date && (!e.last_day || fromDbDate(e.last_day) >= date)) : await db.employee.findMany({
    where: {
      deleted_at: null,
      status: { in: ['ACTIVE', 'NOTICE', 'EXITED'] },
      joined_on: { lte: d },
      OR: [{ last_day: null }, { last_day: { gte: d } }],
      ...(employeeIds ? { id: { in: employeeIds } } : {}),
    },
    select: { id: true, code: true, name: true, designation: true, pay_group_id: true, joined_on: true, last_day: true, department: { select: { id: true, name: true, colour: true } } },
    orderBy: { name: 'asc' },
  });
  const ids = employees.map((e) => e.id);
  const [punches, overrides, leaves, holidays, travel] = opts.loaded ? [
    opts.loaded.punches.get(date) ?? [],
    opts.loaded.overrides.get(date) ?? [],
    opts.loaded.leaves.filter((l) => fromDbDate(l.from_date) <= date && fromDbDate(l.to_date) >= date),
    opts.loaded.holidays, opts.loaded.travel,
  ] : await Promise.all([
    db.punch.findMany({ where: { employee_id: { in: ids }, work_date: d }, orderBy: { punched_at: 'asc' } }),
    db.attendanceOverride.findMany({ where: { employee_id: { in: ids }, work_date: d, deleted_at: null } }),
    db.leaveRequest.findMany({ where: { employee_id: { in: ids }, status: 'APPROVED', deleted_at: null, from_date: { lte: d }, to_date: { gte: d } } }),
    holidaysBetween(db, date, date),
    travelMinutes(db, ids, date, date),
  ]);
  const rulesFor = opts.rulesFor ?? payGroupRulesCache(db);
  const punchesByEmployee = new Map();
  for (const p of punches) {
    const rows = punchesByEmployee.get(p.employee_id) ?? [];
    rows.push(p);
    punchesByEmployee.set(p.employee_id, rows);
  }
  const overridesByEmployee = new Map();
  for (const o of overrides) if (!overridesByEmployee.has(o.employee_id)) overridesByEmployee.set(o.employee_id, o);
  const leavesByEmployee = new Map();
  for (const l of leaves) if (!leavesByEmployee.has(l.employee_id)) leavesByEmployee.set(l.employee_id, l);
  const rows = [];
  for (const e of employees) {
    const rules = await rulesFor(e.pay_group_id);
    const policies = resolvePolicies(rules.policies, date);
    const leave = leavesByEmployee.get(e.id);
    const leavePolicy = pickPolicy(rules.policies, 'LEAVE', date)?.rules;
    const times = opts.times ?? null;
    const ep = times ? hrPunches(date, times) : (punchesByEmployee.get(e.id) ?? []).map(toEnginePunch);
    const isHoliday = holidays.has(date);
    const isOff = rules.weekly_off.includes(dayName(date));
    const day = computeDay({
      date,
      joined_on: fromDbDate(e.joined_on),
      last_day: fromDbDate(e.last_day),
      is_holiday: isHoliday,
      is_weekly_off: isOff,
      // HR's times stand for the day as worked, whatever leave was recorded.
      leave: leave && !times
        ? {
            leave_type: leave.leave_type,
            paid: !!leavePolicy?.types.find((t) => t.code === leave.leave_type)?.paid,
            portion: fromDbDate(leave.from_date) === fromDbDate(leave.to_date) && Number(leave.days) < 1 ? 0.5 : 1,
            request_id: leave.id,
          }
        : null,
      punches: ep,
      travel_min: times ? 0 : (travel.get(e.id)?.[date] ?? 0),
      policies,
      shift_start_min: rules.shift.start_min,
      shift_end_min: shiftEndOnWorkDate(rules.shift),
      shift_break_min: rules.shift.break_min,
    });
    const computed = { status: day.status, day_value: day.day_value, worked_min: day.worked_min, ot_min: day.ot_min, late_min: day.late_min, early_min: day.early_min, due_out_min: day.due_out_min, required_shift_min: day.required_shift_min, shift_shortfall_min: day.shift_shortfall_min };
    const o = overridesByEmployee.get(e.id);
    // A correction settles the day: it is no longer flagged as left early.
    const eff = o
      ? { ...day, status: o.status, day_value: Number(o.day_value), worked_min: o.worked_min, ot_min: o.ot_min, late_min: o.late_min, early_min: 0, overridden: true, flags: [...day.flags, 'OVERRIDDEN'] }
      : day;
    eff.required_shift_min = requiredShiftMinutes(eff);
    eff.shift_shortfall_min = shiftShortfall(eff);
    const ins = ep.filter((p) => p.direction === 'IN');
    const outs = ep.filter((p) => p.direction === 'OUT');
    const lastPunch = ep[ep.length - 1];
    const openNow = date === today && lastPunch?.direction === 'IN';
    // Built-in rules for the person's shift: no attendance policy applies.
    const att = attendanceRulesFor(rules.shift);
    rows.push({
      employee: { id: e.id, code: e.code, name: e.name, designation: e.designation, department: e.department, pay_group_id: e.pay_group_id },
      day: eff,
      computed,
      override: o ? { id: o.id, reason_code: o.reason_code, reason_text: o.reason_text, created_by: o.created_by, created_at: o.created_at, in_min: o.in_min, out_min: o.out_min } : null,
      // HR's times once the day is corrected by them; otherwise the first IN and last OUT.
      in_min: o && o.in_min !== null ? o.in_min : ins.length ? day.first_punch_min : null,
      out_min: o && o.out_min !== null ? o.out_min : outs.length ? day.last_punch_min : null,
      open_now: openNow,
      // A worker who moved sites is here only at their latest open IN, not every
      // site visited that day. Closed and past days have no current site.
      current_site_id: openNow ? lastPunch.site_id : null,
      /** The rules the day is judged by, for HR correcting it */
      context: {
        kind: isHoliday ? 'HOLIDAY' : isOff ? 'WEEKLY_OFF' : 'WORKING',
        shift_start_min: rules.shift.start_min,
        shift_end_min: shiftEndOnWorkDate(rules.shift),
        grace_min: att.grace_min,
        standard_min: att.standard_min,
        half_day_upto_min: att.half_day_upto_min ?? null,
        ot: policies.overtime ? { after_min: policies.overtime.after_min, rounding_min: policies.overtime.rounding_min, daily_cap_min: policies.overtime.daily_cap_min ?? null } : null,
        // Holidays and weekly offs are always paid; work on one is overtime.
        off_day_paid: true,
      },
    });
  }
  return rows;
}


/** Fetch one date range once, then run the same day engine for each requested date. */
export async function dayRegisters(db, dates, employeeIds, today) {
  if (!dates.length) return new Map();
  const ordered = [...new Set(dates)];
  const sorted = [...ordered].sort();
  const from = sorted[0];
  const to = sorted.at(-1);
  const employees = await db.employee.findMany({
    where: {
      deleted_at: null, status: { in: ['ACTIVE', 'NOTICE', 'EXITED'] },
      joined_on: { lte: toDbDate(to) },
      OR: [{ last_day: null }, { last_day: { gte: toDbDate(from) } }],
      ...(employeeIds ? { id: { in: employeeIds } } : {}),
    },
    select: { id: true, code: true, name: true, designation: true, pay_group_id: true, joined_on: true, last_day: true, department: { select: { id: true, name: true, colour: true } } },
    orderBy: { name: 'asc' },
  });
  if (!employees.length) return new Map(ordered.map((date) => [date, []]));
  const ids = employees.map((e) => e.id);
  const range = { gte: toDbDate(from), lte: toDbDate(to) };
  const rulesFor = payGroupRulesCache(db);
  const [punches, overrides, leaves, holidays, travel] = await Promise.all([
    db.punch.findMany({ where: { employee_id: { in: ids }, work_date: range }, orderBy: { punched_at: 'asc' } }),
    db.attendanceOverride.findMany({ where: { employee_id: { in: ids }, work_date: range, deleted_at: null } }),
    db.leaveRequest.findMany({ where: { employee_id: { in: ids }, status: 'APPROVED', deleted_at: null, from_date: { lte: toDbDate(to) }, to_date: { gte: toDbDate(from) } } }),
    holidaysBetween(db, from, to),
    travelMinutes(db, ids, from, to),
    Promise.all([...new Set(employees.map((e) => e.pay_group_id))].map(rulesFor)),
  ]);
  const byDate = (rows) => {
    const grouped = new Map();
    for (const row of rows) {
      const date = fromDbDate(row.work_date);
      const batch = grouped.get(date) ?? [];
      batch.push(row);
      grouped.set(date, batch);
    }
    return grouped;
  };
  const loaded = { employees, punches: byDate(punches), overrides: byDate(overrides), leaves, holidays, travel };
  return new Map(await Promise.all(ordered.map(async (date) => [date, await dayRegister(db, date, employeeIds, today, { loaded, rulesFor })])));
}
