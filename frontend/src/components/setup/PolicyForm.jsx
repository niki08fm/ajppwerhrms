import {
  AJPWER_LEAVE_RULES,
  formatINR,
  formatMinutes,
  GRATUITY_PART_YEAR_LABELS,
  NOTICE_COUNTING,
  NOTICE_COUNTING_LABELS,
  GRATUITY_PART_YEARS,
  describeOvertimeBase,
  describeOvertimeRate,
  overtimeMultiplier,
  overtimeBaseMonthly,
  overtimeComponentKeys,
  OT_BASES,
  OT_BASE_LABELS,
  OT_COMPONENTS,
  OT_COMPONENT_LABELS,
  STATUTORY_GRATUITY_RULES,
} from '@ajpwer/shared';
import { Plus, Trash2 } from 'lucide-react';
import { toPaise, toRupeesInput } from '@/utils';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/states';
import { Field, Input, MoneyInput, Select } from '@/components/ui/form';
import { Switch } from '@/components/ui/overlay';
import { LeaveExample, LeaveRulesForm } from './LeaveRulesForm';
import { useLookups } from '@/hooks/useLookups';

export const DEFAULT_RULES = {
  ATTENDANCE: { standard_min: 540, half_day_min: 0, half_day_upto_min: 240, grace_min: 15 },
  OVERTIME: { multiplier: 2, base: 'COMPONENTS', components: ['basic', 'hra'], divisor: null, hours_per_day: 8, after_min: 30, rounding_min: 30, monthly_cap_min: 3000, daily_cap_min: null, gross_bands: [], counts_from: 'SHIFT_END' },
  WEEKOFF_PAY: { paid: true, sandwich: false },
  HOLIDAY_PAY: { paid: true, sandwich: false },
  HOLIDAY_WORK: { holiday: { mode: 'PAY', rate_pct: 200, base: 'GROSS', min_minutes: 240 }, weekly_off: { mode: 'PAY', rate_pct: 200, base: 'GROSS', min_minutes: 240 } },
  LEAVE: AJPWER_LEAVE_RULES,
  GRATUITY: STATUTORY_GRATUITY_RULES,
  NOTICE_PERIOD: {
    default_days: 30,
    by_designation: [],
    base: 'GROSS',
    divisor: 30,
    counting: 'NEXT_DAY',
    unpaid_absence_not_served: false,
    recover_on_resignation: true,
    recover_on_absconding: true,
    pay_on_termination: true,
    recover_on_misconduct: false,
  },
};

const rateText = (pct) => `${pct}% — normal day plus ${pct - 100 === 100 ? 'one extra day' : pct - 100 === 200 ? 'two extra days' : `${(pct - 100) / 100} extra days`}`;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function HoursInput({ value, onChange, label }) {
  return (
    <Field label={label} hint={formatMinutes(value)}>
      {(id) => <Input id={id} type="number" min={0} value={value} onChange={(e) => onChange(num(e.target.value))} />}
    </Field>
  );
}

/**
 * Overtime multiplier by monthly gross, like PT slabs: each band covers gross up to its limit;
 * the last covers everyone above. No bands: one multiplier for everyone.
 */
function GrossBands({ rules, set }) {
  const bands = rules.gross_bands ?? [];
  const put = (next) => set({ gross_bands: next.map((b, i) => (i === next.length - 1 ? { ...b, upto_gross: null } : b)) });
  const errors = [];
  bands.slice(0, -1).forEach((b, i) => {
    if (!b.upto_gross) errors.push(`Band ${i + 1} needs a gross limit.`);
    else if (i > 0 && bands[i - 1].upto_gross && b.upto_gross <= bands[i - 1].upto_gross) errors.push(`Band ${i + 1} must go higher than band ${i}.`);
  });
  return (
    <fieldset className="rounded-md border p-3 sm:col-span-3">
      <legend className="px-1 text-[13px] font-medium">Multiplier by salary (monthly gross)</legend>
      {!bands.length ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-muted-foreground">No salary bands: {rules.multiplier}× for everyone.</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => set({ gross_bands: [{ upto_gross: 2000000, multiplier: rules.multiplier || 2 }, { upto_gross: null, multiplier: 1.5 }] })}
          >
            <Plus /> Set by salary bands
          </Button>
        </div>
      ) : (
        <>
          <table className="w-full text-[14px]">
            <thead>
              <tr className="text-left text-[12px] text-muted-foreground">
                <th className="pb-1 font-medium">Monthly gross</th>
                <th className="pb-1 font-medium">Up to</th>
                <th className="pb-1 font-medium">Multiplier</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {bands.map((b, i) => {
                const last = i === bands.length - 1;
                const prev = bands[i - 1];
                return (
                  <tr key={i} className="align-middle">
                    <td className="py-1 pr-3 whitespace-nowrap text-muted-foreground">
                      {i === 0 ? (last ? 'Everyone' : 'From ₹0') : prev?.upto_gross ? `From ${formatINR(prev.upto_gross + 100)}` : 'From …'}
                    </td>
                    <td className="py-1 pr-3">
                      {last ? (
                        <span className="text-muted-foreground">and above</span>
                      ) : (
                        <MoneyInput
                          aria-label={`Band ${i + 1} gross up to`}
                          className="w-36"
                          value={b.upto_gross ? toRupeesInput(b.upto_gross) : ''}
                          onChange={(e) => put(bands.map((x, j) => (j === i ? { ...x, upto_gross: e.target.value ? toPaise(e.target.value) : 0 } : x)))}
                        />
                      )}
                    </td>
                    <td className="py-1 pr-3">
                      <div className="flex items-center gap-1">
                        <Input
                          aria-label={`Band ${i + 1} multiplier`}
                          type="number"
                          step="0.01"
                          min={0.1}
                          max={5}
                          className="w-24 num"
                          value={b.multiplier}
                          onChange={(e) => put(bands.map((x, j) => (j === i ? { ...x, multiplier: num(e.target.value) } : x)))}
                        />
                        <span className="text-muted-foreground">×</span>
                      </div>
                    </td>
                    <td className="py-1 text-right">
                      <Button size="icon" variant="ghost" aria-label={`Remove band ${i + 1}`} onClick={() => put(bands.filter((_, j) => j !== i))}>
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {errors.map((m) => (
            <p key={m} className="mt-1 text-[13px] text-destructive" role="alert">{m}</p>
          ))}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const top = bands.at(-2)?.upto_gross ?? 0;
                put([...bands.slice(0, -1), { upto_gross: top + 2000000, multiplier: bands.at(-1).multiplier }, bands.at(-1)]);
              }}
            >
              <Plus /> Add band
            </Button>
            <p className="text-[13px] text-muted-foreground">Remove every band to use one multiplier for everyone.</p>
          </div>
        </>
      )}
    </fieldset>
  );
}

/** A form shaped for each kind. */
export function PolicyForm({ kind, rules, onChange }) {
  const set = (patch) => onChange({ ...rules, ...patch });
  switch (kind) {
    case 'ATTENDANCE': {
      const upto = rules.half_day_upto_min ?? null;
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <HoursInput label="Standard day (minutes)" value={rules.standard_min} onChange={(v) => set({ standard_min: v })} />
          <Field label="Grace (minutes)" hint="Coming in this late is still on time">
            {(id) => <Input id={id} type="number" min={0} value={rules.grace_min} onChange={(e) => set({ grace_min: num(e.target.value) })} />}
          </Field>
          <Field label="Half day up to (minutes)" hint={upto === null ? 'Blank: a full day needs 92% of the standard day' : `${formatMinutes(upto)}; more is a full day`}>
            {(id) => <Input id={id} type="number" min={0} value={upto ?? ''} onChange={(e) => set({ half_day_upto_min: e.target.value === '' ? null : num(e.target.value) })} />}
          </Field>
          <Field label="Half day from (minutes)" hint={rules.half_day_min ? `${formatMinutes(rules.half_day_min)}; less is short and unpaid` : 'Any time worked counts at least half'}>
            {(id) => <Input id={id} type="number" min={0} value={rules.half_day_min} onChange={(e) => set({ half_day_min: num(e.target.value) })} />}
          </Field>
        </div>
      );
    }
    case 'OVERTIME': {
      const selected = overtimeComponentKeys(rules);
      const banded = (rules.gross_bands ?? []).length > 0;
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          {banded ? (
            <Field label="Multiplier" hint="Set by the salary bands below">{(id) => <Input id={id} value="By salary band" disabled />}</Field>
          ) : (
            <Field label="Multiplier" hint="Times the hourly rate: 0.2 = 20%, 0.3 = 30%, 1 = normal rate, 2 = double. Same for everyone; add salary bands to vary it.">{(id) => <Input id={id} type="number" step="0.01" min={0.1} max={5} value={rules.multiplier} onChange={(e) => set({ multiplier: num(e.target.value) })} />}</Field>
          )}
          <Field label="Worked out on">
            {(id) => (
              <Select id={id} value={rules.base === 'GROSS' ? 'GROSS' : 'COMPONENTS'} onChange={(e) => set(e.target.value === 'GROSS' ? { base: 'GROSS', components: undefined } : { base: 'COMPONENTS', components: selected.length ? selected : ['basic'] })}>
                <option value="GROSS">Gross</option>
                <option value="COMPONENTS">Selected salary components</option>
              </Select>
            )}
          </Field>
          <Field label="Days divisor" hint="Blank uses the pay group's calendar">
            {(id) => <Input id={id} type="number" min={1} max={31} value={rules.divisor ?? ''} onChange={(e) => set({ divisor: e.target.value ? num(e.target.value) : null })} />}
          </Field>
          <Field label="Hours per day">{(id) => <Input id={id} type="number" step="0.5" min={1} value={rules.hours_per_day} onChange={(e) => set({ hours_per_day: num(e.target.value) })} />}</Field>
          <Field label="Counts after (minutes)" hint="Below this extra time, no overtime">
            {(id) => <Input id={id} type="number" min={0} value={rules.after_min} onChange={(e) => set({ after_min: num(e.target.value) })} />}
          </Field>
          <Field label="Round down to (minutes)">{(id) => <Input id={id} type="number" min={1} value={rules.rounding_min} onChange={(e) => set({ rounding_min: num(e.target.value) })} />}</Field>
          <Field label="Daily cap (minutes)" hint={rules.daily_cap_min != null ? `${formatMinutes(rules.daily_cap_min)} a day at most` : 'Blank: no daily cap'}>
            {(id) => <Input id={id} type="number" min={0} max={1440} value={rules.daily_cap_min ?? ''} onChange={(e) => set({ daily_cap_min: e.target.value ? num(e.target.value) : null })} />}
          </Field>
          <Field label="Monthly cap (minutes)" hint={rules.monthly_cap_min != null ? `${formatMinutes(rules.monthly_cap_min)} a month at most` : 'Blank: no monthly cap'}>
            {(id) => <Input id={id} type="number" min={0} value={rules.monthly_cap_min ?? ''} onChange={(e) => set({ monthly_cap_min: e.target.value ? num(e.target.value) : null })} />}
          </Field>
          {rules.base !== 'GROSS' && (
            <fieldset className="rounded-md border p-3 sm:col-span-3">
              <legend className="px-1 text-[13px] font-medium">Salary components for overtime</legend>
              <div className="flex flex-wrap gap-5">
                {OT_COMPONENTS.map((component) => (
                  <label key={component} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-primary" checked={selected.includes(component)} onChange={(e) => set({ base: 'COMPONENTS', components: OT_COMPONENTS.filter((key) => key === component ? e.target.checked : selected.includes(key)) })} />
                    {OT_COMPONENT_LABELS[component]}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-[13px] text-muted-foreground">The selected monthly amounts are added together. DA is zero on structures without DA.</p>
              {!selected.length && <p className="mt-2 text-[13px] text-destructive" role="alert">Select at least one salary component.</p>}
            </fieldset>
          )}
          <GrossBands rules={rules} set={set} />
          <p className="sm:col-span-3 text-[13px] text-muted-foreground">
            When overtime starts is built in: at the shift end, or for a late arrival once the shift less 15 minutes is done. This policy sets how it is paid.
          </p>
        </div>
      );
    }
    case 'WEEKOFF_PAY':
    case 'HOLIDAY_PAY':
      return (
        <div className="flex flex-col gap-3 text-[14px]">
          <label className="flex items-center justify-between rounded-md border p-3">
            <span>
              <span className="font-medium">{kind === 'WEEKOFF_PAY' ? 'Weekly offs are paid' : 'Holidays are paid'}</span>
              <span className="block text-[13px] text-muted-foreground">Inside the monthly salary; not deducted.</span>
            </span>
            <Switch checked={rules.paid} onCheckedChange={(v) => set({ paid: v, sandwich: v ? rules.sandwich : false })} label="Paid" />
          </label>
          <label className="flex items-center justify-between rounded-md border p-3">
            <span>
              <span className="font-medium">Sandwich rule</span>
              <span className="block text-[13px] text-muted-foreground">
                If the nearest working days on both sides are absent or short, this off day is unpaid too. Approved leave does not trigger it.
              </span>
            </span>
            <Switch checked={rules.sandwich} disabled={!rules.paid} onCheckedChange={(v) => set({ sandwich: v })} label="Sandwich rule" />
          </label>
        </div>
      );
    case 'HOLIDAY_WORK':
      return (
        <div className="grid gap-4 md:grid-cols-2">
          {['holiday', 'weekly_off'].map((k) => (
            <div key={k} className="flex flex-col gap-3 rounded-md border p-3">
              <div className="font-medium">{k === 'holiday' ? 'Working a holiday' : 'Working a weekly off'}</div>
              <Field label="Pays">
                {(id) => (
                  <Select
                    id={id}
                    value={rules[k].mode === 'NONE' ? 'NONE' : String(rules[k].rate_pct)}
                    onChange={(e) => set({ [k]: e.target.value === 'NONE' ? { ...rules[k], mode: 'NONE' } : { ...rules[k], mode: 'PAY', rate_pct: Number(e.target.value) } })}
                  >
                    <option value="NONE">Nothing extra</option>
                    {[150, 200, 250, 300].map((p) => (
                      <option key={p} value={p}>
                        {rateText(p)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Worked out on">
                {(id) => (
                  <Select id={id} value={rules[k].base} onChange={(e) => set({ [k]: { ...rules[k], base: e.target.value } })}>
                    {OT_BASES.map((b) => (
                      <option key={b} value={b}>
                        {OT_BASE_LABELS[b]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Minimum to qualify (minutes)" hint={formatMinutes(rules[k].min_minutes)}>
                {(id) => <Input id={id} type="number" min={0} value={rules[k].min_minutes} onChange={(e) => set({ [k]: { ...rules[k], min_minutes: num(e.target.value) } })} />}
              </Field>
            </div>
          ))}
        </div>
      );
    case 'GRATUITY':
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Qualifies after (years)">
            {(id) => <Input id={id} type="number" step="0.5" min={0} value={rules.min_years} onChange={(e) => set({ min_years: num(e.target.value) })} />}
          </Field>
          <Field label="Warn from (years)" hint="Leavers between this and qualifying get a warning">
            {(id) => <Input id={id} type="number" step="0.5" min={0} value={rules.flag_from_years} onChange={(e) => set({ flag_from_years: num(e.target.value) })} />}
          </Field>
          <Field label="Days' wages a year">
            {(id) => <Input id={id} type="number" min={0} value={rules.days_per_year} onChange={(e) => set({ days_per_year: num(e.target.value) })} />}
          </Field>
          <Field label="Days in a month" hint="A month's wages ÷ this is a day's">
            {(id) => <Input id={id} type="number" min={1} max={31} value={rules.divisor} onChange={(e) => set({ divisor: num(e.target.value) })} />}
          </Field>
          <Field label="Worked out on" hint="The last month's wages">
            {(id) => (
              <Select id={id} value={rules.base} onChange={(e) => set({ base: e.target.value })}>
                {OT_BASES.map((b) => (
                  <option key={b} value={b}>
                    {OT_BASE_LABELS[b]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Part of a year">
            {(id) => (
              <Select id={id} value={rules.part_year} onChange={(e) => set({ part_year: e.target.value })}>
                {GRATUITY_PART_YEARS.map((p) => (
                  <option key={p} value={p}>
                    {GRATUITY_PART_YEAR_LABELS[p]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Ceiling (₹)" hint={rules.max_amount === null ? 'No ceiling' : formatINR(rules.max_amount)}>
            {(id) => <Input id={id} type="number" min={0} value={toRupeesInput(rules.max_amount)} onChange={(e) => set({ max_amount: e.target.value === '' ? null : toPaise(e.target.value) })} />}
          </Field>
        </div>
      );
    case 'LEAVE':
      return <LeaveRulesForm rules={rules} onChange={onChange} />;
    case 'NOTICE_PERIOD':
      return <NoticeRulesForm rules={rules} set={set} />;
  }
}

/** Notice days by designation, what a day is worth, and what each kind of exit does. */
function NoticeRulesForm({ rules, set }) {
  const { data: lk } = useLookups();
  const rows = rules.by_designation ?? [];
  const put = (next) => set({ by_designation: next });
  const toggles = [
    ['recover_on_resignation', 'Resignation without full notice: recover the days short from the F&F'],
    ['recover_on_absconding', 'Absconding: recover the full notice from the F&F'],
    ['pay_on_termination', 'Terminated by the company (not misconduct): pay the notice not given'],
    ['recover_on_misconduct', 'Terminated for misconduct: recover notice from the employee'],
    ['unpaid_absence_not_served', 'Unpaid absent days during the notice do not count as notice served'],
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Notice for everyone else (days)" hint="Designations not listed below">
          {(id) => <Input id={id} type="number" min={0} max={365} value={rules.default_days} onChange={(e) => set({ default_days: num(e.target.value) })} />}
        </Field>
        <Field label="A day of notice is" hint={`${OT_BASE_LABELS[rules.base]} ÷ ${rules.divisor}`}>
          {(id) => (
            <div className="flex items-center gap-2">
              <Select id={id} value={rules.base} onChange={(e) => set({ base: e.target.value })}>
                {OT_BASES.map((b) => <option key={b} value={b}>{OT_BASE_LABELS[b]}</option>)}
              </Select>
              <span className="text-muted-foreground">÷</span>
              <Input aria-label="Days in a month" type="number" min={1} max={31} className="w-20" value={rules.divisor} onChange={(e) => set({ divisor: num(e.target.value) })} />
            </div>
          )}
        </Field>
        <Field label="Counting">
          {(id) => (
            <Select id={id} value={rules.counting} onChange={(e) => set({ counting: e.target.value })}>
              {NOTICE_COUNTING.map((c) => <option key={c} value={c}>{NOTICE_COUNTING_LABELS[c]}</option>)}
            </Select>
          )}
        </Field>
      </div>

      <div>
        <div className="mb-1.5 text-sm font-medium">Notice by designation</div>
        <p className="mb-2 text-[13px] text-muted-foreground">The designation the person holds on the day they leave decides the notice.</p>
        {rows.length > 0 && (
          <table className="mb-2 w-full max-w-xl text-[14px]">
            <thead>
              <tr className="text-left text-[13px] text-muted-foreground">
                <th className="pb-1 font-medium">Designation</th>
                <th className="pb-1 font-medium">Notice (days)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  <td className="py-1 pr-3">
                    <Input aria-label={`Designation ${i + 1}`} list="notice-designations" value={row.designation} onChange={(e) => put(rows.map((x, j) => (j === i ? { ...x, designation: e.target.value } : x)))} />
                  </td>
                  <td className="py-1 pr-3">
                    <Input aria-label={`Notice days ${i + 1}`} type="number" min={0} max={365} className="w-28 num" value={row.days} onChange={(e) => put(rows.map((x, j) => (j === i ? { ...x, days: num(e.target.value) } : x)))} />
                  </td>
                  <td className="py-1">
                    <Button variant="ghost" size="icon" aria-label={`Remove ${row.designation || 'row'}`} onClick={() => put(rows.filter((_, j) => j !== i))}>
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <datalist id="notice-designations">{(lk?.designations ?? []).map((d) => <option key={d} value={d} />)}</datalist>
        <Button variant="outline" size="sm" onClick={() => put([...rows, { designation: '', days: rules.default_days }])}>
          <Plus /> Add a designation
        </Button>
      </div>

      <div className="flex flex-col gap-2 rounded-md border bg-card px-3 py-2.5">
        {toggles.map(([key, label], i) => (
          <label key={key} className={`flex items-center justify-between gap-3 text-[14px] ${i ? 'border-t pt-2' : ''}`}>
            <span>{label}</span>
            <Switch checked={!!rules[key]} onCheckedChange={(v) => set({ [key]: v })} label={label} />
          </label>
        ))}
      </div>
    </div>
  );
}

const r2 = (p) => formatINR(Math.round(p), { paise: true });

/** Every policy form shows a worked example in rupees before saving. Policy settings are abstract; rupees are not. */
export function WorkedExample({ kind, rules, s }) {
  let body = null;
  const day = s.gross / s.divisor;
  if (kind === 'OVERTIME') {
    if (rules.base === 'COMPONENTS' && !rules.components?.length) return <Notice tone="warning">Select at least one salary component to see the hourly rate.</Notice>;
    const base = overtimeBaseMonthly(rules, s);
    const div = rules.divisor ?? s.divisor;
    const hourly = base / (div * rules.hours_per_day);
    const paidMinutes = Math.min(600, rules.monthly_cap_min ?? 600);
    const mult = overtimeMultiplier(rules, s.gross);
    const ten = hourly * (paidMinutes / 60) * mult;
    body = (
      <>
        On a {formatINR(s.gross)} worker, {describeOvertimeBase(rules)} is {formatINR(base)}, so an hour is {formatINR(base)} ÷ ({div} × {rules.hours_per_day}) ={' '}
        <strong>{r2(hourly)}</strong>; ten hours of overtime at {mult}×{rules.gross_bands?.length ? ' (the band for this gross)' : ''} pays <strong>{formatINR(Math.round(ten))}</strong>.
        {rules.gross_bands?.length ? ` Multipliers by gross: ${describeOvertimeRate(rules)}.` : ''}
        {' It starts at the shift end, or for a late arrival once the shift less 15 minutes is done (built in). On a holiday or weekly off, every hour worked is overtime at this rate.'}
        {rules.after_min > 0 && ` Extra time under ${rules.after_min} minutes earns nothing; above it, time is rounded down to ${rules.rounding_min}-minute steps.`}
        {rules.daily_cap_min != null ? ` At most ${formatMinutes(rules.daily_cap_min)} counts in one day; HR sees any time above it.` : ''}
        {rules.monthly_cap_min != null ? ` Anything above ${formatMinutes(rules.monthly_cap_min)} a month is unpaid and reported on the payslip.` : ''}
      </>
    );
  } else if (kind === 'ATTENDANCE') {
    const upto = rules.half_day_upto_min ?? null;
    const late = rules.grace_min + 5;
    body = (
      <>
        {upto === null ? (
          <>
            A day of {formatMinutes(Math.ceil(rules.standard_min * 0.92))} or more is present (92% of {formatMinutes(rules.standard_min)}); {formatMinutes(rules.half_day_min)} or more is a half
            day; less is short and unpaid.
          </>
        ) : (
          <>
            More than {formatMinutes(upto)} worked is a full day; up to {formatMinutes(upto)} is a half day
            {rules.half_day_min > 0 ? `, and under ${formatMinutes(rules.half_day_min)} is short and unpaid` : ''}.
          </>
        )}{' '}
        Coming in up to {rules.grace_min} minutes after shift start is on time, and the day ends at shift end. Someone in {late} minutes after shift start is {late} minutes late, and their day
        ends {formatMinutes(rules.standard_min)} after they came in. Late logins and early punch-outs are flagged for HR; neither is deducted.
      </>
    );
  } else if (kind === 'WEEKOFF_PAY' || kind === 'HOLIDAY_PAY') {
    const what = kind === 'WEEKOFF_PAY' ? 'Sunday' : 'holiday';
    body = !rules.paid ? (
      <>
        Every {what} is unpaid: {formatINR(Math.round(day))} less for each one in the month on {formatINR(s.gross)} ÷ {s.divisor}.
      </>
    ) : rules.sandwich ? (
      <>
        Absent Saturday and Monday with a {what} between means <strong>three days'</strong> loss of pay, not two — {formatINR(Math.round(day * 3))} rather than {formatINR(Math.round(day * 2))} on{' '}
        {formatINR(s.gross)}.
      </>
    ) : (
      <>
        Absent Saturday and Monday with a {what} between costs two days — {formatINR(Math.round(day * 2))} on {formatINR(s.gross)}. The {what} stays paid.
      </>
    );
  } else if (kind === 'HOLIDAY_WORK') {
    const w = rules.weekly_off;
    const base = w.base === 'BASIC' ? s.basic : w.base === 'BASIC_HRA' ? s.basic + s.hra : s.gross;
    const extra = ((base / s.divisor) * (w.rate_pct - 100)) / 100;
    body =
      w.mode === 'NONE' ? (
        <>Working a weekly off earns nothing extra.</>
      ) : (
        <>
          Working a paid Sunday at {rateText(w.rate_pct)} adds <strong>{formatINR(Math.round(extra))}</strong> on {formatINR(s.gross)} — the day's own pay is already inside the salary, so the line
          pays the difference. Hours worked on an off day never count as overtime too.
        </>
      );
  } else if (kind === 'GRATUITY') {
    // 7 years 8 months of service.
    const years = rules.part_year === 'PRO_RATA' ? 7.67 : rules.part_year === 'OVER_SIX_MONTHS' ? 8 : 7;
    const wages = rules.base === 'BASIC' ? s.basic : rules.base === 'BASIC_HRA' ? s.basic + s.hra : s.gross;
    const full = Math.round((wages * rules.days_per_year * years) / rules.divisor);
    const capped = rules.max_amount !== null && full > rules.max_amount;
    body = (
      <>
        Leaving after 7 years 8 months on {formatINR(wages)} {OT_BASE_LABELS[rules.base].toLowerCase()}: {formatINR(wages)} × {rules.days_per_year} × {years} ÷ {rules.divisor} ={' '}
        <strong>{formatINR(capped ? rules.max_amount : full)}</strong>
        {capped ? `, the ceiling` : ''}. Under {rules.min_years} years nothing is paid
        {rules.flag_from_years < rules.min_years ? `; from ${rules.flag_from_years} years the settlement carries a warning to check` : ''}.
      </>
    );
  } else if (kind === 'LEAVE') {
    body = <LeaveExample rules={rules} s={s} />;
  } else if (kind === 'NOTICE_PERIOD') {
    const wages = rules.base === 'BASIC' ? s.basic : rules.base === 'BASIC_HRA' ? s.basic + s.hra : s.gross;
    const dayPay = Math.round(wages / Math.max(1, rules.divisor));
    const notice = rules.default_days;
    const short = Math.min(15, notice);
    body = (
      <>
        On {formatINR(s.gross)} gross, a day of notice is {formatINR(wages)} ÷ {rules.divisor} = <strong>{formatINR(dayPay)}</strong>. With {notice} days' notice:{' '}
        {rules.recover_on_resignation ? <>resigning and leaving {short} days early recovers {short} × {formatINR(dayPay)} = <strong>{formatINR(dayPay * short)}</strong> from the F&F (HR can waive it there)</> : <>leaving early recovers nothing</>};{' '}
        {rules.pay_on_termination ? <>terminating with immediate effect pays the employee <strong>{formatINR(dayPay * notice)}</strong></> : <>a termination pays no notice</>}.
      </>
    );
  }
  return body ? (
    <Notice tone="info">
      <span className="font-medium">Worked example. </span>
      {body}
    </Notice>
  ) : null;
}
