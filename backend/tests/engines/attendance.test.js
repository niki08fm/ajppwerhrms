import { describe, expect, it } from 'vitest';
import { assemblePayslip, assignWorkDate, computeDay, dayIntervals, overrideDiffers, pairPunches, projectLabourCost, resolvePolicies, runEmployeeMonth } from '../../src/calculations/index.js';
import { istMidnight, monthDates, dayName } from '@ajpwer/shared';
import {
  ATTENDANCE,
  fullDay,
  HOLIDAY_PAID,
  HOLIDAY_WORK,
  NINE_HOUR_DAY,
  OVERTIME,
  OVERTIME_FROM_SHIFT_END,
  payslipInput,
  policy,
  punch,
  R,
  SHIFT_BREAK,
  SHIFT_END,
  SHIFT_START,
  WEEKOFF_PAID,
  WEEKOFF_SANDWICH,
} from './fixtures.js';

const day = (date, punches = fullDay(date), policies = [ATTENDANCE, OVERTIME], extra = {}) =>
  computeDay({
    date,
    joined_on: '2025-01-01',
    last_day: null,
    is_holiday: false,
    is_weekly_off: false,
    leave: null,
    punches,
    policies: resolvePolicies(policies, date),
    shift_start_min: SHIFT_START,
    ...extra,
  });

/** September 2026, Sundays off, full days on every working day unless changed. */
function september(overrides = {}, skip = []) {
  const punches = {};
  for (const d of monthDates('2026-09')) {
    if (dayName(d) === 'SUN' || skip.includes(d)) continue;
    punches[d] = fullDay(d);
  }
  return {
    ym: '2026-09',
    joined_on: '2025-01-01',
    last_day: null,
    weekly_off: ['SUN'],
    holidays: [],
    shift_start_min: SHIFT_START,
    policies: [ATTENDANCE, WEEKOFF_PAID, HOLIDAY_PAID],
    punches,
    leave: {},
    overrides: {},
    ...overrides,
  };
}

describe('Step 1 — pairing', () => {
  it('two INs with no OUT: the first closes unmatched; a missing punch-out is a full day with no overtime', () => {
    const d = day('2026-09-01', [punch('2026-09-01', '09:00', 'IN'), punch('2026-09-01', '09:05', 'IN'), punch('2026-09-01', '20:30', 'OUT')]);
    expect(d.pairs).toHaveLength(2);
    expect(d.pairs[0].out).toBeNull();
    expect(d.status).toBe('MISSING_PUNCH');
    expect(d.day_value).toBe(1);
    expect(d.ot_min).toBe(0);
  });

  it('an OUT with no IN is an orphan, flagged, never negative hours', () => {
    const r = pairPunches([punch('2026-09-01', '17:30', 'OUT')]);
    expect(r.orphan_outs).toHaveLength(1);
    expect(r.worked_min).toBe(0);
    const d = day('2026-09-01', [punch('2026-09-01', '17:30', 'OUT')]);
    expect(d.flags).toContain('ORPHAN_OUT');
    expect(d.worked_min).toBe(0);
  });

  it('break minutes are the gaps between pairs', () => {
    const r = pairPunches([punch('2026-09-01', '09:00', 'IN'), punch('2026-09-01', '13:00', 'OUT'), punch('2026-09-01', '13:45', 'IN'), punch('2026-09-01', '18:00', 'OUT')]);
    expect(r.worked_min).toBe(240 + 255);
    expect(r.break_min).toBe(45);
  });
});

describe('Step 2 — classification thresholds', () => {
  it('4 hours or more is a full day; short of 8 h 45 m it is shown to HR', () => {
    const d = day('2026-09-01', [punch('2026-09-01', '09:00', 'IN'), punch('2026-09-01', '13:30', 'OUT')]);
    expect([d.status, d.day_value]).toEqual(['PRESENT', 1]);
    expect(d.flags).toContain('SHORT_HOURS');
    expect(day('2026-09-01', [punch('2026-09-01', '09:00', 'IN'), punch('2026-09-01', '17:45', 'OUT')]).flags).not.toContain('SHORT_HOURS');
  });
  it('under 4 hours is a half day, shown to HR; no punch at all is absent', () => {
    const d = day('2026-09-01', [punch('2026-09-01', '09:00', 'IN'), punch('2026-09-01', '10:00', 'OUT')]);
    expect([d.status, d.day_value]).toEqual(['HALF_DAY', 0.5]);
    expect(d.flags).toContain('UNDER_FOUR_HOURS');
    expect(day('2026-09-01', []).status).toBe('ABSENT');
  });
  it('before joining is NOT_JOINED, after the last day is EXITED', () => {
    expect(day('2026-09-01', [], [ATTENDANCE], { joined_on: '2026-09-10' }).status).toBe('NOT_JOINED');
    expect(day('2026-09-20', [], [ATTENDANCE], { last_day: '2026-09-15' }).status).toBe('EXITED');
  });
  it('needs no attendance policy: the rules are built in', () => {
    const d = day('2026-09-01', fullDay('2026-09-01'), []);
    expect(d.flags).not.toContain('NO_ATTENDANCE_POLICY');
    expect(d.status).toBe('PRESENT');
  });
});

describe('§20.17 Cross-site day', () => {
  it('one day valued by total hours, both sites recorded, cost split by minutes between two projects', () => {
    const d = day('2026-09-02', [
      punch('2026-09-02', '08:00', 'IN', 'alpha'),
      punch('2026-09-02', '12:00', 'OUT', 'alpha'),
      punch('2026-09-02', '13:00', 'IN', 'beta'),
      punch('2026-09-02', '17:00', 'OUT', 'beta'),
    ]);
    expect(d.status).toBe('PRESENT');
    expect(d.worked_min).toBe(480);
    expect(d.sites).toEqual(['alpha', 'beta']);
    expect(d.cross_site).toBe(true);

    const cost = projectLabourCost([{ employee_id: 'e1', ctc_month: R(30000), intervals: dayIntervals(d) }], { alpha: 'P-ALPHA', beta: 'P-BETA' });
    const alpha = cost.find((c) => c.project_id === 'P-ALPHA');
    const beta = cost.find((c) => c.project_id === 'P-BETA');
    expect(alpha.minutes).toBe(240);
    expect(beta.minutes).toBe(240);
    expect(alpha.cost).toBe(R(15000));
    expect(beta.cost).toBe(R(15000));
  });
});

describe('§20.18 Policy versioning', () => {
  it('an attendance policy no longer changes the day: the 15-minute grace is built in', () => {
    const strict = policy('ATTENDANCE', { standard_min: 480, half_day_min: 240, grace_min: 5 }, '2025-04-01', null, 1);
    const d = day('2026-04-01', [punch('2026-04-01', '09:12', 'IN'), punch('2026-04-01', '18:00', 'OUT')], [strict]);
    expect(d.late_min).toBe(0);
    expect(day('2026-04-01', [punch('2026-04-01', '09:16', 'IN'), punch('2026-04-01', '18:30', 'OUT')], [strict]).late_min).toBe(16);
  });

  it('two overlapping versions: the later valid_from covering the date wins', () => {
    const a = policy('ATTENDANCE', { standard_min: 480, half_day_min: 240, grace_min: 15 }, '2025-01-01', null, 1);
    const b = policy('ATTENDANCE', { standard_min: 480, half_day_min: 240, grace_min: 5 }, '2026-06-01', null, 2);
    expect(resolvePolicies([a, b], '2026-05-31').attendance.grace_min).toBe(15);
    expect(resolvePolicies([a, b], '2026-06-01').attendance.grace_min).toBe(5);
  });
});

describe('§20.19 Holidays and weekly offs are always paid', () => {
  // Saturday 12 and Monday 14 September 2026, Sunday 13 off.
  it('absent Saturday and Monday with Sunday off: two days LOP; there is no sandwich rule, even with an old sandwich policy attached', () => {
    const m = runEmployeeMonth(september({ policies: [ATTENDANCE, WEEKOFF_SANDWICH, HOLIDAY_PAID] }, ['2026-09-12', '2026-09-14']));
    expect(m.totals.lop_days).toBe(2);
    expect(m.totals.sandwiched).toEqual([]);
  });
  it('weekly offs are paid with no weekly-off policy at all', () => {
    const m = runEmployeeMonth(september({ policies: [ATTENDANCE] }));
    expect(m.totals.paid_days).toBe(30);
    expect(m.totals.lop_days).toBe(0);
  });
  it("HR's correction of an off day still wins", () => {
    const m = runEmployeeMonth(september({ overrides: { '2026-09-13': { status: 'WEEKLY_OFF', day_value: 0, worked_min: 0, ot_min: 0, late_min: 0 } } }));
    expect(m.totals.lop_days).toBe(1);
  });
});

describe('§20.20 Work on a holiday or weekly off is overtime', () => {
  it('every hour worked on a holiday is overtime, paid at the overtime policy; the day stays a paid day', () => {
    const input = september({ holidays: ['2026-09-17'], policies: [ATTENDANCE, OVERTIME, HOLIDAY_WORK] });
    input.punches['2026-09-17'] = [punch('2026-09-17', '08:00', 'IN'), punch('2026-09-17', '19:00', 'OUT')];
    const m = runEmployeeMonth(input);
    const d = m.days.find((x) => x.date === '2026-09-17');
    expect(d.status).toBe('HOLIDAY_WORKED');
    expect(d.day_value).toBe(1);
    expect(d.ot_min).toBe(11 * 60); // all 11 hours
    expect(m.offday_work).toEqual([]); // no separate off-day pay, even with an old off-day policy attached
    expect(m.totals.paid_days).toBe(30);
    const notWorked = september({ holidays: ['2026-09-17'], policies: [ATTENDANCE, OVERTIME, HOLIDAY_WORK] });
    delete notWorked.punches['2026-09-17'];
    const without = runEmployeeMonth(notWorked);
    expect(m.totals.ot_min).toBe(without.totals.ot_min + 11 * 60);
    expect(m.totals.offday_ot_min).toBe(11 * 60);

    const p = assemblePayslip(payslipInput({ attendance: m.totals, offday_work: m.offday_work, overtime_rules: OVERTIME.rules }));
    expect(p.lines.filter((l) => l.kind === 'OFFDAY')).toEqual([]);
    expect(p.lines.find((l) => l.kind === 'OT').name).toMatch(/at 2×/);
  });

  it("a weekly off worked follows the overtime policy's minimum, rounding and daily cap", () => {
    const capped = policy('OVERTIME', { ...OVERTIME.rules, daily_cap_min: 4 * 60 });
    const input = september({ policies: [ATTENDANCE, capped] });
    input.punches['2026-09-06'] = [punch('2026-09-06', '09:00', 'IN'), punch('2026-09-06', '15:20', 'OUT')]; // 6h 20m
    input.punches['2026-09-13'] = [punch('2026-09-13', '09:00', 'IN'), punch('2026-09-13', '09:20', 'OUT')]; // 20 min: under the 30-minute minimum
    const m = runEmployeeMonth(input);
    const sixth = m.days.find((x) => x.date === '2026-09-06');
    expect(sixth).toMatchObject({ status: 'OFF_WORKED', day_value: 1, ot_min: 4 * 60, ot_capped_min: 2 * 60 }); // 6h rounded to 30 min, capped at 4h
    expect(m.days.find((x) => x.date === '2026-09-13')).toMatchObject({ status: 'OFF_WORKED', ot_min: 0 });
  });

  it('a missing punch-out on an off day counts no overtime', () => {
    const input = september({ policies: [ATTENDANCE, OVERTIME] });
    input.punches['2026-09-06'] = [punch('2026-09-06', '09:00', 'IN')];
    const d = runEmployeeMonth(input).days.find((x) => x.date === '2026-09-06');
    expect(d).toMatchObject({ status: 'OFF_WORKED', day_value: 1, ot_min: 0 });
    expect(d.flags).toContain('MISSING_PUNCH_OFF_DAY');
  });
});

describe('Worked example: every working day present plus 4 hours on a Sunday', () => {
  it('November: 30 paid days, no LOP, gross ₹30,000 plus 4 overtime hours at 0.3×', () => {
    const punches = {};
    for (const d of monthDates('2026-11')) if (dayName(d) !== 'SUN') punches[d] = fullDay(d);
    punches['2026-11-08'] = [punch('2026-11-08', '09:00', 'IN'), punch('2026-11-08', '13:00', 'OUT')]; // Sunday, 4 hours
    const rules = { multiplier: 0.3, base: 'GROSS', divisor: null, hours_per_day: 8, after_min: 0, rounding_min: 30, monthly_cap_min: null, daily_cap_min: null, gross_bands: [], counts_from: 'SHIFT_END' };
    const m = runEmployeeMonth({ ym: '2026-11', joined_on: '2025-01-01', last_day: null, weekly_off: ['SUN'], holidays: [], shift_start_min: SHIFT_START, policies: [ATTENDANCE, policy('OVERTIME', rules)], punches, leave: {}, overrides: {} });
    expect(m.totals).toMatchObject({ paid_days: 30, lop_days: 0, ot_min: 240, offday_ot_min: 240 });

    // Calendar divisor 30: an hour of ₹30,000 is ₹30,000 ÷ (30 × 8) = ₹125; 4 hours at 0.3× = ₹150.
    const p = assemblePayslip(payslipInput({ ym: '2026-11', monthly_gross: R(30000), attendance: m.totals, divisor: 30, overtime_rules: rules }));
    expect(p.lines.find((l) => l.kind === 'OT')).toMatchObject({ amount: R(150) });
    expect(p.gross).toBe(R(30000) + R(150));
    // Net = gross less the month's deductions (PF, PT, tax).
    expect(p.net).toBe(p.gross - p.lines.filter((l) => l.kind === 'DEDUCTION').reduce((a, l) => a + l.amount, 0));
  });
});

describe('Late logins and early punch-outs are flagged, never deducted', () => {
  it('a month of late arrivals and early exits costs no pay, and both are counted', () => {
    const input = september({ policies: [NINE_HOUR_DAY, WEEKOFF_PAID, HOLIDAY_PAID], shift_end_min: SHIFT_END });
    for (const d of Object.keys(input.punches)) input.punches[d] = [punch(d, '09:00', 'IN'), punch(d, '18:00', 'OUT')];
    for (const d of ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04']) input.punches[d] = [punch(d, '09:40', 'IN'), punch(d, '18:00', 'OUT')];
    input.punches['2026-09-05'] = [punch('2026-09-05', '09:00', 'IN'), punch('2026-09-05', '17:00', 'OUT')];
    const m = runEmployeeMonth(input);
    expect(m.totals.late_days).toBe(4);
    expect(m.totals.early_out_days).toBe(5); // the four late ones left at 18:00, short of nine hours; one left at 17:00
    expect(m.totals.paid_days).toBe(30);
    expect(m.totals.lop_days).toBe(0);
  });
});

/** One day under AJPWER's rules: general shift 09:00–18:00, 9-hour day, 15 minutes' grace. */
const ajDay = (punches, policies = [NINE_HOUR_DAY, OVERTIME_FROM_SHIFT_END], extra = {}) =>
  day('2026-09-01', punches, policies, { shift_end_min: SHIFT_END, shift_break_min: SHIFT_BREAK, ...extra });
const at = (inAt, outAt) => [punch('2026-09-01', inAt, 'IN'), punch('2026-09-01', outAt, 'OUT')];

describe('AJPWER attendance: a 9-hour shift, 15 minutes excused, half day under 4 hours', () => {
  it('under 4 hours worked is a half day; 4 hours or more is a full day', () => {
    expect(ajDay(at('09:00', '12:59')).status).toBe('HALF_DAY');
    expect(ajDay(at('09:00', '13:00')).status).toBe('PRESENT');
    expect(ajDay(at('09:00', '09:30')).status).toBe('HALF_DAY');
    expect(ajDay(at('09:00', '13:01')).day_value).toBe(1);
  });

  it('within the 15-minute grace nobody is late; past it, lateness counts from 09:00', () => {
    expect(ajDay(at('09:15', '18:00')).late_min).toBe(0);
    const d = ajDay(at('09:16', '18:30'));
    expect(d.late_min).toBe(16);
    expect(d.flags).toContain('LATE');
  });

  it('the day ends at 18:00, or 8 h 45 m after a late arrival', () => {
    expect(ajDay(at('08:40', '18:00')).due_out_min).toBe(SHIFT_END);
    expect(ajDay(at('09:15', '18:00')).due_out_min).toBe(SHIFT_END);
    expect(ajDay(at('09:30', '18:30')).due_out_min).toBe(18 * 60 + 15);
    expect(ajDay(at('10:00', '19:00')).due_out_min).toBe(18 * 60 + 45);
  });

  it('leaving before the day ends is flagged as early, never deducted', () => {
    const early = ajDay(at('09:00', '17:40'));
    expect(early.early_min).toBe(20);
    expect(early.flags).toContain('EARLY_OUT');
    expect(early.status).toBe('PRESENT');
    expect(early.day_value).toBe(1);
    // In late at 09:30 and out at 18:00: fifteen minutes short of 8 h 45 m.
    expect(ajDay(at('09:30', '18:00')).early_min).toBe(15);
    expect(ajDay(at('09:30', '18:15')).early_min).toBe(0);
    expect(ajDay(at('09:15', '18:00')).early_min).toBe(0);
  });

  it('a day with a missing punch is not called early', () => {
    const d = ajDay([punch('2026-09-01', '09:00', 'IN')]);
    expect(d.status).toBe('MISSING_PUNCH');
    expect(d.early_min).toBe(0);
  });
});

describe('AJPWER overtime: from shift end, or once 8 h 45 m are done after a late arrival', () => {
  it('on time: overtime starts at 18:00; coming in early earns none', () => {
    expect(ajDay(at('09:00', '20:00')).ot_min).toBe(120);
    expect(ajDay(at('08:00', '19:00')).ot_min).toBe(60);
  });

  it('inside the grace period (09:15) overtime still starts at 18:00', () => {
    expect(ajDay(at('09:15', '19:00')).ot_min).toBe(60);
  });

  it('after a late arrival overtime starts once 8 h 45 m are done', () => {
    expect(ajDay(at('09:30', '18:15')).ot_min).toBe(0);
    expect(ajDay(at('09:30', '20:00')).ot_min).toBe(105);
    expect(ajDay(at('10:00', '19:00')).ot_min).toBe(15);
    expect(ajDay(at('09:30', '18:00')).ot_min).toBe(0);
  });

  it('overtime is the time worked after it starts, at any site', () => {
    const moved = [punch('2026-09-01', '09:05', 'IN', 'site-A'), punch('2026-09-01', '13:00', 'OUT', 'site-A'), punch('2026-09-01', '13:40', 'IN', 'site-B'), punch('2026-09-01', '19:30', 'OUT', 'site-B')];
    const d = ajDay(moved, undefined, { travel_min: 30 });
    expect(d.worked_min).toBe(235 + 30 + 350);
    expect(d.ot_min).toBe(90);
  });

  it('the policy minimum and rounding still apply', () => {
    const rounded = policy('OVERTIME', { ...OVERTIME_FROM_SHIFT_END.rules, after_min: 30, rounding_min: 30 });
    expect(ajDay(at('09:00', '18:25'), [NINE_HOUR_DAY, rounded]).ot_min).toBe(0);
    expect(ajDay(at('09:00', '19:10'), [NINE_HOUR_DAY, rounded]).ot_min).toBe(60);
  });

  it('a night shift ending after midnight counts overtime past its end the next morning', () => {
    const night = [punch('2026-09-01', '20:55', 'IN'), { ...punch('2026-09-02', '06:45', 'OUT'), work_date: '2026-09-01' }];
    const d = ajDay(night, [NINE_HOUR_DAY, OVERTIME_FROM_SHIFT_END], { shift_start_min: 21 * 60, shift_end_min: 30 * 60 });
    expect(d.late_min).toBe(0);
    expect(d.ot_min).toBe(45);
  });

  it('overtime is recorded without an overtime policy; the policy decides only how it is paid', () => {
    expect(ajDay(at('09:00', '19:20'), [NINE_HOUR_DAY]).ot_min).toBe(80);
  });
});

describe('§20.22 / §20.23 Overrides', () => {
  it('an override changes the effective day, leaves the computed day intact, and stores both; revert restores exactly', () => {
    const base = september({}, ['2026-09-08']);
    const before = runEmployeeMonth(base);
    const computed = before.days.find((d) => d.date === '2026-09-08');
    expect(computed.status).toBe('ABSENT');

    const after = runEmployeeMonth({ ...base, overrides: { '2026-09-08': { status: 'PRESENT', day_value: 1, worked_min: 480, ot_min: 0, late_min: 0 } } });
    const eff = after.days.find((d) => d.date === '2026-09-08');
    expect(eff.status).toBe('PRESENT');
    expect(eff.overridden).toBe(true);
    expect(eff.computed).toEqual({ status: 'ABSENT', day_value: 0, worked_min: 0, ot_min: 0, late_min: 0 });
    expect(after.totals.paid_days).toBe(before.totals.paid_days + 1);

    const reverted = runEmployeeMonth(base);
    expect(reverted.totals).toEqual(before.totals);
  });

  it('an override that changes nothing is rejected', () => {
    const c = { status: 'PRESENT', day_value: 1, worked_min: 510, ot_min: 0, late_min: 0 };
    expect(overrideDiffers(c, { ...c })).toBe(false);
    expect(overrideDiffers(c, { ...c, late_min: 5 })).toBe(true);
  });
});

describe('§20.24 Overnight shift', () => {
  it('an out-punch at 01:30 closing an IN from the previous evening belongs to the previous work date', () => {
    const inAt = new Date(istMidnight('2026-09-10').getTime() + 20 * 60 * 60_000); // 20:00 on the 10th
    const outAt = new Date(istMidnight('2026-09-11').getTime() + 90 * 60_000); // 01:30 on the 11th
    expect(assignWorkDate(outAt, 'OUT', { direction: 'IN', work_date: '2026-09-10', at: inAt.getTime() })).toBe('2026-09-10');
    // An IN at 01:30 is a new day.
    expect(assignWorkDate(outAt, 'IN', { direction: 'IN', work_date: '2026-09-10', at: inAt.getTime() })).toBe('2026-09-11');
    // No open IN: the calendar date in IST.
    expect(assignWorkDate(outAt, 'OUT', null)).toBe('2026-09-11');

    const d = day('2026-09-10', [punch('2026-09-10', '20:00', 'IN'), { ...punch('2026-09-11', '01:30', 'OUT'), work_date: '2026-09-10' }]);
    expect(d.worked_min).toBe(330);
    expect(d.pairs[0].out).not.toBeNull();
  });

  it('work date is derived in Asia/Kolkata: 00:30 IST is the new day even though it is the previous day in UTC', () => {
    const at = new Date('2026-09-10T19:00:00Z'); // 00:30 IST on the 11th
    expect(assignWorkDate(at, 'IN', null)).toBe('2026-09-11');
  });
});
