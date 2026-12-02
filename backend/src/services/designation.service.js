import { addDays, serviceLength } from '@ajpwer/shared';
import { fromDbDate, toDbDate } from '../utils/dbDates.js';
import { AppError } from '../utils/errors.js';

/*
 * Designations: a list in Settings, and each person's designations over time.
 *
 * A designation typed anywhere is matched to the list ignoring case, so "supervisor" and
 * "Supervisor" are one designation; a new one is added to the list. Each person's history runs
 * from their joining date; a change starts on its effective date and ends the previous period
 * the day before. People recorded before the history existed get one period, from joining.
 */

/** Time worked from one day to another, both days counted: 1 Jan 2025 to 31 Aug 2026 is 1 year 8 months. */
export const tenure = (from, to) => serviceLength(from, addDays(to, 1));

/** The list's spelling of a designation, adding it to the list when it is new. */
export async function canonicalDesignation(db, name) {
  const clean = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!clean) throw new AppError('VALIDATION', 'Choose a designation.', 422, 'designation');
  const found = await db.designation.findFirst({ where: { deleted_at: null, name: { equals: clean, mode: 'insensitive' } } });
  if (found) return found.name;
  const made = await db.designation.create({ data: { name: clean } });
  return made.name;
}

/** Stored periods, oldest first. */
async function storedPeriods(db, employeeId) {
  return db.employeeDesignation.findMany({ where: { employee_id: employeeId, deleted_at: null }, orderBy: { valid_from: 'asc' } });
}

/**
 * Someone's designations as from–to periods, oldest first. The last period runs to their last
 * day, or is open (to: null) while they are still employed.
 */
export async function designationPeriods(db, e) {
  const rows = await storedPeriods(db, e.id);
  const lastDay = fromDbDate(e.last_day);
  const periods = rows.length
    ? rows.map((r) => ({ designation: r.designation, from: fromDbDate(r.valid_from), to: fromDbDate(r.valid_to) }))
    : [{ designation: e.designation, from: fromDbDate(e.joined_on), to: null }];
  const last = periods.at(-1);
  if (!last.to && lastDay) last.to = lastDay;
  return periods.map((p) => ({ ...p, length: p.to ? tenure(p.from, p.to) : null }));
}

/**
 * Change someone's designation from a date. The current period ends the day before; a change
 * on the current period's own start date corrects it instead.
 */
export async function changeDesignation(tx, e, designation, effectiveFrom, actor) {
  const joined = fromDbDate(e.joined_on);
  if (effectiveFrom < joined) throw new AppError('VALIDATION', 'A designation change cannot start before the joining date.', 422, 'designation_effective_from');
  let rows = await storedPeriods(tx, e.id);
  if (!rows.length) {
    // The history starts with the designation held so far, from joining.
    await tx.employeeDesignation.create({ data: { employee_id: e.id, designation: e.designation, valid_from: toDbDate(joined), created_by: actor } });
    rows = await storedPeriods(tx, e.id);
  }
  const current = rows.at(-1);
  const currentFrom = fromDbDate(current.valid_from);
  if (effectiveFrom < currentFrom) {
    throw new AppError('VALIDATION', `The current designation started on ${currentFrom}. A change must start on or after that date.`, 422, 'designation_effective_from');
  }
  if (effectiveFrom === currentFrom) {
    await tx.employeeDesignation.update({ where: { id: current.id }, data: { designation } });
    return;
  }
  await tx.employeeDesignation.update({ where: { id: current.id }, data: { valid_to: toDbDate(addDays(effectiveFrom, -1)) } });
  await tx.employeeDesignation.create({ data: { employee_id: e.id, designation, valid_from: toDbDate(effectiveFrom), created_by: actor } });
}

/**
 * Someone's career in the company, oldest first: joining, each designation change, each salary
 * revision (old and new monthly gross), each pay group move, and the exit. With the designation
 * periods (from–to) and the total service.
 */
export async function employeeJourney(db, e) {
  const [periods, salaries, groups] = await Promise.all([
    designationPeriods(db, e),
    db.employeeSalary.findMany({ where: { employee_id: e.id, deleted_at: null }, orderBy: { valid_from: 'asc' }, select: { valid_from: true, monthly_gross: true, reason: true, mode: true } }),
    db.employeePayGroup.findMany({ where: { employee_id: e.id }, orderBy: { valid_from: 'asc' }, include: { pay_group: { select: { name: true } } } }),
  ]);
  const joined = fromDbDate(e.joined_on);
  const lastDay = fromDbDate(e.last_day);
  const events = [];
  if (joined) {
    events.push({
      kind: 'JOINED',
      date: joined,
      designation: periods[0]?.designation ?? e.designation,
      department: e.department?.name ?? null,
      monthly_gross: salaries[0] ? Number(salaries[0].monthly_gross) : null,
      pay_group: groups[0]?.pay_group.name ?? null,
    });
  }
  for (let i = 1; i < periods.length; i++) events.push({ kind: 'DESIGNATION', date: periods[i].from, from: periods[i - 1].designation, to: periods[i].designation });
  for (let i = 1; i < salaries.length; i++) {
    const before = Number(salaries[i - 1].monthly_gross);
    const after = Number(salaries[i].monthly_gross);
    events.push({ kind: 'SALARY', date: fromDbDate(salaries[i].valid_from), from_gross: before, to_gross: after, change_pct: before ? Math.round(((after - before) / before) * 1000) / 10 : null, reason: salaries[i].reason });
  }
  for (let i = 1; i < groups.length; i++) events.push({ kind: 'PAY_GROUP', date: fromDbDate(groups[i].valid_from), from: groups[i - 1].pay_group.name, to: groups[i].pay_group.name });
  if (e.resigned_on && e.exit_reason) events.push({ kind: 'EXIT_NOTICE', date: fromDbDate(e.resigned_on), reason: e.exit_reason });
  if (lastDay) events.push({ kind: 'LAST_DAY', date: lastDay, reason: e.exit_reason });
  const order = { JOINED: 0, DESIGNATION: 1, SALARY: 2, PAY_GROUP: 3, EXIT_NOTICE: 4, LAST_DAY: 5 };
  events.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
  return {
    joined_on: joined,
    last_day: lastDay,
    status: e.status,
    service: joined ? tenure(joined, lastDay ?? new Date().toISOString().slice(0, 10)) : null,
    designations: periods,
    events,
  };
}
