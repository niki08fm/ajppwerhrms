import { addDays, diffDays, noticeDaysFor } from '@ajpwer/shared';

/*
 * The notice period at exit. Pure.
 *
 * The days come from the NOTICE_PERIOD policy, by the designation the person holds when they
 * leave (else the policy's default). The notice date is the day notice was given: the
 * resignation date, or the date of the termination letter.
 *
 *   NEXT_DAY counting (default): notice starts the day after it is given.
 *     Full notice ends on notice date + days; served = last day − notice date.
 *   SAME_DAY counting: the day notice is given is day 1.
 *     Full notice ends on notice date + days − 1; served = last day − notice date + 1.
 *
 * Who owes whom depends on the kind of exit (each switchable in the policy):
 *   RESIGNATION             the employee owes the days short          (RECOVER)
 *   ABSCONDING              no notice served: the full notice         (RECOVER)
 *   TERMINATION             the company owes the notice not given     (PAY)
 *   TERMINATION_MISCONDUCT  nothing, unless the policy recovers it    (RECOVER)
 *   anything else           nothing
 *
 * When the policy says so, unpaid absent days inside the notice do not count as served.
 */
export function computeNotice({ reason, designation, notice_date: noticeDate, last_day: lastDay, rules, unpaid_absent_days: absent = 0 }) {
  if (!rules || !noticeDate || !lastDay) return null;
  const { days: required, matched } = noticeDaysFor(rules, designation);
  const sameDay = rules.counting === 'SAME_DAY';
  const direction =
    reason === 'RESIGNATION' ? (rules.recover_on_resignation ? 'RECOVER' : null)
    : reason === 'ABSCONDING' ? (rules.recover_on_absconding ? 'RECOVER' : null)
    : reason === 'TERMINATION' ? (rules.pay_on_termination ? 'PAY' : null)
    : reason === 'TERMINATION_MISCONDUCT' ? (rules.recover_on_misconduct ? 'RECOVER' : null)
    : null;
  const fullNoticeLastDay = required > 0 ? addDays(noticeDate, sameDay ? required - 1 : required) : noticeDate;
  let served = reason === 'ABSCONDING' ? 0 : Math.max(0, diffDays(noticeDate, lastDay) + (sameDay ? 1 : 0));
  const absentCounted = direction === 'RECOVER' && rules.unpaid_absence_not_served ? Math.min(absent, served) : 0;
  served -= absentCounted;
  const shortfall = Math.max(0, required - served);
  return {
    direction,
    designation: designation ?? null,
    matched_designation: matched,
    required_days: required,
    full_notice_last_day: fullNoticeLastDay,
    served_days: served,
    absent_days_not_served: absentCounted,
    shortfall_days: shortfall,
    counting: sameDay ? 'SAME_DAY' : 'NEXT_DAY',
  };
}

/** "Supervisor: 60 days' notice; 15 served (2 unpaid absent days not counted)" */
export function describeNotice(n) {
  const who = n.matched_designation ? n.matched_designation : `${n.designation || 'This designation'} (default)`;
  const absent = n.absent_days_not_served ? `, ${n.absent_days_not_served} unpaid absent day${n.absent_days_not_served === 1 ? '' : 's'} not counted` : '';
  return `${who}: ${n.required_days} days' notice; ${n.served_days} served${absent}`;
}
