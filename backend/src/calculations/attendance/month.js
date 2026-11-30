import { daysInMonth } from '@ajpwer/shared';
import { leaveMonth } from '../leave/index.js';
import { attendanceSummary, requiredShiftMinutes, shiftShortfall } from './summary.js';

const OFF_STATUSES = ['HOLIDAY', 'WEEKLY_OFF', 'HOLIDAY_WORKED', 'OFF_WORKED'];
const WORKING_STATUSES = ['PRESENT', 'HALF_DAY', 'SHORT', 'MISSING_PUNCH'];

export const isOffStatus = (s) => OFF_STATUSES.includes(s);

const round2 = (n) => Math.round(n * 100) / 100;

/** Step 5 — the monthly pass, run after every day is classified. Pure. */
export function computeMonth(input) {
  // Layer 3: effective = override if one exists, otherwise computed. A correction settles the day: it is no longer flagged as left early.
  const days = input.days.map((d) => {
    const o = input.overrides[d.date];
    if (!o) return { ...d, computed: null, overridden: false };
    return {
      ...d,
      status: o.status,
      day_value: o.day_value,
      worked_min: o.worked_min,
      ot_min: o.ot_min,
      late_min: o.late_min,
      early_min: 0,
      // A day corrected by its times shows HR's times; a marked day keeps the punches.
      first_punch_min: o.in_min ?? d.first_punch_min,
      last_punch_min: o.out_min ?? d.last_punch_min,
      leave_days: 0,
      provisional: false,
      flags: [...d.flags, 'OVERRIDDEN'],
      computed: { status: d.status, day_value: d.day_value, worked_min: d.worked_min, ot_min: d.ot_min, late_min: d.late_min },
      overridden: true,
    };
  });

  // Retain physical attendance before leave allocation changes an absence to paid
  // leave. These are reporting fields; payment continues to use the effective day.
  for (const d of days) {
    d.baseline_status = d.status;
    d.work_day_value = d.status === 'ON_LEAVE' ? 0 : d.day_value;
    d.required_shift_min = requiredShiftMinutes(d);
    d.shift_shortfall_min = shiftShortfall(d);
  }

  // 5a — leave: recorded leave is paid from its balance, and absences from the automatic type.
  // Before the off days, so an absence paid as leave does not trigger the sandwich rule.
  const leave = input.leave ? leaveMonth(days, input.leave) : null;

  // 5b — off days. Holidays and weekly offs are always paid days: there is no weekly-off or
  // holiday policy and no sandwich rule. Hours worked on one are overtime (counted per day),
  // paid by the pay group's overtime policy. HR's correction of a day still wins.
  const sandwiched = [];
  const offday_work = [];
  for (const d of days) {
    if (!isOffStatus(d.status)) continue;
    if (!d.overridden) d.day_value = 1;
    d.provisional = false;
  }

  // 5c — totals. Late arrivals and early punch-outs are counted for HR, never deducted.
  const dim = daysInMonth(input.ym);
  const inWindow = days.filter((d) => d.status !== 'NOT_JOINED' && d.status !== 'EXITED');
  const day_value_sum = round2(days.reduce((s, d) => s + d.day_value, 0));
  const paid_days = day_value_sum;
  const lop_days = round2(dim - paid_days);
  const windowValue = round2(inWindow.reduce((s, d) => s + d.day_value, 0));
  const lop_in_window = round2(Math.max(0, inWindow.length - windowValue));
  const count = (pred) => days.filter(pred).length;
  const working = (d) => WORKING_STATUSES.includes(d.status);
  const summary = attendanceSummary(days);

  return {
    ym: input.ym,
    days,
    offday_work,
    leave,
    attendance_summary: summary,
    totals: {
      days_in_month: dim,
      days_in_employment: inWindow.length,
      present: count((d) => d.status === 'PRESENT'),
      half_day: count((d) => d.status === 'HALF_DAY'),
      absent: count((d) => d.status === 'ABSENT'),
      short: count((d) => d.status === 'SHORT'),
      missing_punch: count((d) => d.status === 'MISSING_PUNCH'),
      leave_paid: count((d) => d.status === 'ON_LEAVE' && d.day_value > 0),
      leave_unpaid: count((d) => d.status === 'ON_LEAVE' && d.day_value === 0),
      /** Days paid as leave, half days included; auto_leave_days of them taken automatically for absences */
      leave_days: round2(days.reduce((s, d) => s + (d.leave_days ?? 0), 0)),
      auto_leave_days: round2(days.reduce((s, d) => s + (d.auto_leave ?? 0), 0)),
      weekly_off: count((d) => d.status === 'WEEKLY_OFF' || d.status === 'OFF_WORKED'),
      holidays: count((d) => d.status === 'HOLIDAY' || d.status === 'HOLIDAY_WORKED'),
      off_days_worked: count((d) => d.status === 'HOLIDAY_WORKED' || d.status === 'OFF_WORKED'),
      late_days: count((d) => d.late_min > 0 && working(d)),
      early_out_days: count((d) => d.early_min > 0 && working(d)),
      // Hours worked on holidays and weekly offs are overtime too.
      ot_min: days.reduce((s, d) => s + (d.ot_min ?? 0), 0),
      offday_ot_min: days.reduce((s, d) => s + (isOffStatus(d.status) ? d.ot_min ?? 0 : 0), 0),
      ot_capped_min: days.reduce((s, d) => s + (d.ot_capped_min ?? 0), 0),
      worked_min: days.reduce((s, d) => s + d.worked_min, 0),
      day_value_sum,
      paid_days,
      lop_days,
      lop_in_window,
      partial: inWindow.length < dim,
      sandwiched,
      overridden_days: count((d) => d.overridden),
      working_days: summary.working_days,
      present_days: summary.present_days,
      absent_days: summary.absent_days,
      raw_absent_days: summary.raw_absent_days,
      paid_leave_days: summary.paid_leave_days,
      unpaid_leave_days: summary.unpaid_leave_days,
      late_minutes: summary.late_minutes,
      shift_shortfall_min: summary.shift_shortfall_min,
    },
  };
}
