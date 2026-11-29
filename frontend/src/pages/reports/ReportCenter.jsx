import { useMemo, useState } from 'react';
import * as Pop from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarRange, Check, ChevronDown, Download, FileSpreadsheet, LayoutList, Search } from 'lucide-react';
import { addMonths, COMPANIES, istDate, ymOf } from '@ajpwer/shared';
import { api, download, errorMessage } from '@/services/api';
import { useSession } from '@/context/SessionContext';
import { useDebounced } from '@/hooks';
import { useLookups } from '@/hooks/useLookups';
import { cn } from '@/utils';
import { Money, Mono, PageHeader, PersonLink, Stat } from '@/components/bits';
import { DataTable } from '@/components/data-table';
import { EmptyState, ErrorState, SkeletonRows } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { useLenders } from '@/pages/payroll/Money';

/*
 * The report center: every payroll report over a period of months, added up, plus joiners,
 * exits and overtime hours. Periods are whole months; presets end with last month.
 */

const thisMonth = () => ymOf(istDate(new Date()));
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortYm = (ym) => `${SHORT[Number(ym.slice(5, 7)) - 1]} ’${ym.slice(2, 4)}`;
const fyStart = (ym) => `${Number(ym.slice(5, 7)) >= 4 ? ym.slice(0, 4) : Number(ym.slice(0, 4)) - 1}-04`;
const PRESETS = [
  { key: 'last', label: 'Last month', range: (now) => [addMonths(now, -1), addMonths(now, -1)] },
  { key: '3m', label: 'Last 3 months', range: (now) => [addMonths(now, -3), addMonths(now, -1)] },
  { key: '6m', label: 'Last 6 months', range: (now) => [addMonths(now, -6), addMonths(now, -1)] },
  { key: '12m', label: 'Last 12 months', range: (now) => [addMonths(now, -12), addMonths(now, -1)] },
  { key: 'fy', label: 'This tax year', range: (now) => [fyStart(addMonths(now, -1)), addMonths(now, -1)] },
  { key: 'custom', label: 'Custom', range: null },
];

const GROUP_HELP = {
  Payroll: 'Pay added up over the months',
  Statutory: 'PF, ESI, PT and TDS for the period',
  People: 'Joiners, exits, overtime and salary revisions',
  Cost: 'Full cost to company and OT for customer approval',
  Analysis: 'Departments, settlements and one-offs',
};

const rangeText = (from, to) => (from === to ? shortYm(from) : `${shortYm(from)} – ${shortYm(to)}`);

/** The period filter: a small button that opens the presets and a custom month range. */
function PeriodFilter({ preset, from, to, onApply }) {
  const [open, setOpen] = useState(false);
  const now = thisMonth();
  const [draft, setDraft] = useState({ preset, from, to });
  const pick = PRESETS.find((p) => p.key === draft.preset);
  const [dFrom, dTo] = draft.preset === 'custom' ? [draft.from, draft.to] : pick.range(now);
  const ok = /^\d{4}-\d{2}$/.test(dFrom) && /^\d{4}-\d{2}$/.test(dTo) && dFrom <= dTo;
  const label = PRESETS.find((p) => p.key === preset)?.label ?? 'Period';
  return (
    <Pop.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) setDraft({ preset, from, to }); }}>
      <Pop.Trigger asChild>
        <button aria-label={`Period: ${label}`} className="flex h-10 items-center gap-2 rounded-md border bg-card px-3 text-left shadow-xs hover:border-primary/40">
          <CalendarRange className="size-4 text-muted-foreground" aria-hidden />
          <span className="font-medium">{preset === 'custom' ? 'Custom' : label}</span>
          <span className="text-[13px] text-muted-foreground">{rangeText(from, to)}</span>
          <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
        </button>
      </Pop.Trigger>
      <Pop.Portal>
        <Pop.Content align="start" sideOffset={6} className="z-50 w-[min(92vw,20rem)] rounded-lg border bg-popover p-2 text-popover-foreground shadow-lg">
          <div className="px-2 pt-1 pb-2 text-[12px] font-semibold tracking-wider text-muted-foreground uppercase">Period</div>
          <div role="radiogroup" aria-label="Period" className="flex flex-col gap-0.5">
            {PRESETS.map((p) => {
              const [a, z] = p.range ? p.range(now) : [draft.from, draft.to];
              return (
                <button
                  key={p.key}
                  role="radio"
                  aria-checked={draft.preset === p.key}
                  onClick={() => setDraft({ ...draft, preset: p.key })}
                  className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[14px]', draft.preset === p.key ? 'bg-primary/10 text-primary' : 'hover:bg-accent')}
                >
                  <Check className={cn('size-4', draft.preset === p.key ? 'opacity-100' : 'opacity-0')} aria-hidden />
                  <span className="flex-1 font-medium">{p.label}</span>
                  {p.range && <span className="text-[12px] text-muted-foreground">{rangeText(a, z)}</span>}
                </button>
              );
            })}
          </div>
          {draft.preset === 'custom' && (
            <div className="mt-2 grid grid-cols-2 gap-2 border-t px-1 pt-3">
              <label className="text-[12px] text-muted-foreground">From month
                <Input type="month" aria-label="From month" className="mt-1" value={draft.from} max={draft.to} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
              </label>
              <label className="text-[12px] text-muted-foreground">To month
                <Input type="month" aria-label="To month" className="mt-1" value={draft.to} min={draft.from} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
              </label>
              {!ok && <p className="col-span-2 text-[12px] text-destructive">The first month must not be after the last.</p>}
            </div>
          )}
          <div className="mt-3 flex items-center justify-between border-t px-1 pt-2">
            <span className="text-[12px] text-muted-foreground">{ok ? rangeText(dFrom, dTo) : ''}</span>
            <Button size="sm" disabled={!ok} onClick={() => { onApply({ preset: draft.preset, from: dFrom, to: dTo }); setOpen(false); }}>Apply</Button>
          </div>
        </Pop.Content>
      </Pop.Portal>
    </Pop.Root>
  );
}

/** The report chooser: a dropdown with a search box, reports grouped. */
function ReportPicker({ groups, value, onChange }) {
  const [open, setOpen] = useState(false);
  const current = groups.flatMap(([, items]) => items).find((x) => x.key === value);
  return (
    <Pop.Root open={open} onOpenChange={setOpen}>
      <Pop.Trigger asChild>
        <button
          aria-label={`Report: ${current?.label ?? 'choose'}`}
          className="flex h-10 w-full items-center gap-2 rounded-md border bg-card px-3 text-left shadow-xs hover:border-primary/40 sm:w-72"
        >
          <LayoutList className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-[13px] text-muted-foreground">Report</span>
          <span className="min-w-0 flex-1 truncate font-medium">{current?.label ?? 'Choose a report'}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </Pop.Trigger>
      <Pop.Portal>
        <Pop.Content align="start" sideOffset={6} className="z-50 w-[min(92vw,22rem)] overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg">
          <Command label="Reports" loop>
            <div className="flex items-center gap-2 border-b px-3">
              <Search className="size-4 text-muted-foreground" aria-hidden />
              <Command.Input autoFocus placeholder="Search reports…" className="h-10 w-full bg-transparent text-[14px] outline-none placeholder:text-muted-foreground" />
            </div>
            <Command.List className="max-h-[60vh] overflow-y-auto p-1">
              <Command.Empty className="px-3 py-6 text-center text-[13px] text-muted-foreground">No report by that name.</Command.Empty>
              {groups.map(([group, items]) => (
                <Command.Group
                  key={group}
                  heading={<span className="flex flex-col"><span>{group}</span><span className="font-normal normal-case tracking-normal text-muted-foreground/80">{GROUP_HELP[group]}</span></span>}
                  className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:uppercase"
                >
                  {items.map((item) => (
                    <Command.Item
                      key={item.key}
                      value={`${item.label} ${group}`}
                      onSelect={() => { onChange(item.key); setOpen(false); }}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[14px] data-[selected=true]:bg-accent"
                    >
                      <Check className={cn('size-4 text-primary', item.key === value ? 'opacity-100' : 'opacity-0')} aria-hidden />
                      {item.label}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </Pop.Content>
      </Pop.Portal>
    </Pop.Root>
  );
}

export default function ReportCenter() {
  const { can } = useSession();
  const [sp, setSp] = useSearchParams();
  const now = thisMonth();
  const preset = sp.get('period') ?? '6m';
  const report = sp.get('report') ?? 'summary';
  const company = sp.get('company') ?? '';
  const department = sp.get('department') ?? '';
  const site = sp.get('site') ?? '';
  const lender = sp.get('lender') ?? '';
  const lk = useLookups();
  const lenders = useLenders();
  // OURS, CLIENT (every client) or CLIENT:<name>.
  const lenderQs = report !== 'loans' || !lender ? {} : lender.startsWith('CLIENT:') ? { lender: 'CLIENT', lender_name: lender.slice(7) } : { lender };
  const [customFrom, setCustomFrom] = useState(sp.get('from') ?? addMonths(now, -3));
  const [customTo, setCustomTo] = useState(sp.get('to') ?? addMonths(now, -1));
  const [from, to] = preset === 'custom' ? [customFrom, customTo] : PRESETS.find((p) => p.key === preset).range(now);
  const set = (patch) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
      return n;
    });
  const [text, setText] = useState('');
  const q = useDebounced(text, 250);
  const list = useQuery({ queryKey: ['period-reports'], queryFn: () => api.get('/reports/period').then((r) => r.data), staleTime: Infinity });
  const valid = /^\d{4}-\d{2}$/.test(from) && /^\d{4}-\d{2}$/.test(to) && from <= to;
  const r = useQuery({
    queryKey: ['period-report', report, from, to, company, department, site, lenderQs, q],
    queryFn: () => api.get(`/reports/period/${report}`, { from, to, company: company || undefined, department_id: department || undefined, site_id: site || undefined, ...lenderQs, q: q || undefined }).then((x) => x.data),
    enabled: valid,
    placeholderData: (prev) => (prev?.key === report ? prev : undefined),
  });
  const [exporting, setExporting] = useState(null);
  const [exportError, setExportError] = useState(null);
  const exp = async (format) => {
    setExportError(null);
    setExporting(format);
    try {
      const qs = new URLSearchParams({ from, to, format, ...(company ? { company } : {}), ...(department ? { department_id: department } : {}), ...(site ? { site_id: site } : {}), ...lenderQs, ...(q ? { q } : {}) });
      await download(`/reports/period/${report}?${qs}`, `report-${report}-${from}${to !== from ? `-to-${to}` : ''}.${format}`);
    } catch (e) {
      setExportError(errorMessage(e));
    } finally {
      setExporting(null);
    }
  };
  const groups = useMemo(() => {
    const out = new Map();
    for (const item of list.data ?? []) out.set(item.group, [...(out.get(item.group) ?? []), item]);
    return [...out];
  }, [list.data]);
  const current = list.data?.find((x) => x.key === report);
  const rep = r.data;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Report center"
        description="Every payroll report for any run of months, added up: pay, statutory, joiners, exits and overtime. Figures come from each month's saved payroll."
      />

      {/* Report, period and company: one compact row */}
      <div className="flex flex-wrap items-center gap-2">
        <ReportPicker groups={groups} value={report} onChange={(k) => set({ report: k })} />
        <PeriodFilter
          preset={preset}
          from={from}
          to={to}
          onApply={(next) => {
            if (next.preset === 'custom') {
              setCustomFrom(next.from);
              setCustomTo(next.to);
              set({ period: 'custom', from: next.from, to: next.to });
            } else set({ period: next.preset, from: '', to: '' });
          }}
        />
        <Select className="w-full sm:w-40" aria-label="Company" value={company} onChange={(e) => set({ company: e.target.value })}>
          <option value="">Both companies</option>
          {COMPANIES.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </Select>
        <Select className="w-full sm:w-44" aria-label="Department" value={department} onChange={(e) => set({ department: e.target.value })}>
          <option value="">All departments</option>
          {(lk.data?.departments ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
        <Select className="w-full sm:w-44" aria-label="Site" value={site} onChange={(e) => set({ site: e.target.value })}>
          <option value="">All sites</option>
          {(lk.data?.sites ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
        {report === 'loans' && (
          <Select className="w-full sm:w-48" aria-label="Lent by" value={lender} onChange={(e) => set({ lender: e.target.value })}>
            <option value="">Any lender</option>
            <option value="OURS">Lent by {lenders.data?.ours ?? 'us'}</option>
            <option value="CLIENT">Lent by any client</option>
            {(lenders.data?.clients ?? []).map((c) => <option key={c} value={`CLIENT:${c}`}>Lent by {c}</option>)}
          </Select>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-semibold">{current?.label ?? 'Report'}</h2>
            </div>
          </div>
          <Card>
            {(
              <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
                {report !== 'summary' && (
                  <div className="relative w-64">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-8" value={text} onChange={(e) => setText(e.target.value)} placeholder="Filter by name or code" aria-label="Filter by name or code" />
                  </div>
                )}
                <span className="text-[13px] text-muted-foreground num">{rep && !rep.empty && report !== 'summary' && `${rep.rows.length.toLocaleString('en-IN')} row${rep.rows.length === 1 ? '' : 's'}${q ? ` matching “${q}”` : ''}`}</span>
                <div className="flex-1" />
                <Button variant="outline" size="sm" disabled={!can('reports.export') || !rep || r.isFetching || !!exporting} loading={exporting === 'csv'} onClick={() => exp('csv')}><Download /> CSV</Button>
                <Button variant="outline" size="sm" disabled={!can('reports.export') || !rep || r.isFetching || !!exporting} loading={exporting === 'xlsx'} onClick={() => exp('xlsx')}><FileSpreadsheet /> XLSX</Button>
              </div>
            )}
            {exportError && <p role="alert" className="border-b px-4 py-3 text-sm text-destructive">{exportError}</p>}
            {!valid ? (
              <EmptyState title="Choose a period" body="Pick the first and last month; the first must not be after the last." />
            ) : r.isLoading ? (
              <SkeletonRows rows={10} />
            ) : r.isError ? (
              <ErrorState error={r.error} onRetry={() => r.refetch()} />
            ) : rep?.empty ? (
              <EmptyState title="No payroll in this period" body={rep.notes?.[0] ?? 'Run payroll for a month in this period to see its reports.'} />
            ) : rep && report === 'summary' ? (
              <PeriodSummary rep={rep} />
            ) : rep ? (
              <ReportTable rep={rep} q={q} />
            ) : null}
          </Card>
      </div>
    </div>
  );
}

function ReportTable({ rep, q }) {
  const cols = useMemo(
    () =>
      rep.columns.map((c, i) => ({
        id: c.key,
        header: c.flat_label ?? c.label,
        align: c.money || typeof rep.rows[0]?.[c.key] === 'number' ? 'right' : 'left',
        sticky: i === 0 && rep.key === 'register' ? true : c.key === 'name' && rep.key === 'register',
        width: c.key === 'name' ? 180 : c.key === 'code' ? 80 : undefined,
        cell: (row) => {
          const v = row[c.key];
          if (c.key === 'name' && row.employee_id) return <PersonLink id={row.employee_id} name={v} />;
          if (c.money) return <Money value={v} />;
          if (c.mono) return <Mono>{String(v ?? '')}</Mono>;
          if (c.key.endsWith('_pct') && typeof v === 'number') return <span className="num">{v.toLocaleString('en-IN')}%</span>;
          return <span className={c.key === 'reason' ? 'whitespace-normal' : ''}>{typeof v === 'number' ? v.toLocaleString('en-IN') : String(v ?? '')}</span>;
        },
      })),
    [rep],
  );
  return (
    <>
      {Array.isArray(rep.extra?.by_month) && rep.extra.by_month.length > 0 && (
        <div className="flex flex-wrap gap-2 px-3 pt-3">
          {rep.extra.by_month.map((m) => (
            <Card key={m.ym} className="px-3 py-2 text-[14px]">
              <div className="text-[12px] text-muted-foreground">{m.month}</div>
              <div className="font-semibold num">{m.count}</div>
            </Card>
          ))}
        </div>
      )}
      {rep.key === 'loans' && Array.isArray(rep.extra?.by_lender) && rep.extra.by_lender.length > 0 && <LoanLenders rows={rep.extra.by_lender} single={rep.period?.from === rep.period?.to} />}
      {rep.key === 'pt' && Array.isArray(rep.extra?.by_state) && (
        <div className="flex flex-wrap gap-2 px-3 pt-3">
          {rep.extra.by_state.map((s) => (
            <Card key={s.state} className="px-3 py-2 text-[14px]">
              <div className="font-medium">{s.state}</div>
              <div className="text-muted-foreground">{s.people} people · <Money value={s.amount} /></div>
            </Card>
          ))}
        </div>
      )}
      {rep.rows.length === 0 ? (
        <EmptyState title="Nothing in this report" body={q ? `No rows match “${q}”.` : 'This report has no rows for this period.'} />
      ) : (
        <DataTable
          columns={cols}
          rows={rep.rows}
          rowId={(row) => `${row.ref ?? ''}${row.employee_id ?? ''}${row.code ?? ''}${row.item ?? ''}${row.state ?? ''}${row.department ?? ''}${row.ym ?? ''}${row.last_day ?? ''}`}
          virtualiseAbove={200}
          maxHeight="62vh"
          footer={
            rep.totals ? (
              <tr>
                {rep.columns.map((c, i) => (
                  <td key={c.key} className={cn('border-t bg-card px-3 py-2 text-[14px] font-semibold', (c.money || typeof rep.totals[c.key] === 'number') && 'text-right num', i === 0 && 'sticky left-0')}>
                    {c.money && typeof rep.totals[c.key] === 'number' ? <Money value={rep.totals[c.key]} /> : typeof rep.totals[c.key] === 'number' ? rep.totals[c.key].toLocaleString('en-IN') : String(rep.totals[c.key] ?? '')}
                  </td>
                ))}
              </tr>
            ) : undefined
          }
        />
      )}
    </>
  );
}

/** Loans and advances by who lent: given, recovered in the period, till date and pending. */
export function LoanLenders({ rows, single }) {
  return (
    <div className="grid gap-2 px-3 pt-3 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((g) => (
        <Card key={`${g.lender_type}:${g.lender}`} className="px-3 py-2 text-[14px]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium">{g.lender_type === 'OURS' ? 'Lent by us' : `Lent by ${g.lender}`}</span>
            <span className="text-[12px] text-muted-foreground">{g.count} record{g.count === 1 ? '' : 's'}</span>
          </div>
          <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[13px]">
            <dt className="text-muted-foreground">{single ? 'Recovered this month' : 'Recovered in period'}</dt>
            <dd className="text-right"><Money value={g.during} /></dd>
            <dt className="text-muted-foreground">Recovered till date</dt>
            <dd className="text-right"><Money value={g.to_date} /></dd>
            <dt className="text-muted-foreground">Pending</dt>
            <dd className="text-right font-semibold"><Money value={g.pending} /></dd>
          </dl>
        </Card>
      ))}
    </div>
  );
}

/** Headline figures, full salary to net pay for the period, and pay month by month. */
function PeriodSummary({ rep }) {
  const x = rep.extra;
  const max = Math.max(1, ...rep.rows.map((r) => Math.abs(r.amount)));
  const trendMax = Math.max(1, ...x.trend.map((m) => m.ctc));
  return (
    <div className="flex flex-col gap-5 p-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="People paid" value={x.headcount} sub={`${x.payslips} payslips over ${x.months_run} month${x.months_run === 1 ? '' : 's'}`} />
        <Stat label="Gross" value={<Money value={x.gross} />} />
        <Stat label="Net pay" value={<Money value={x.net} />} />
        <Stat label="Cost to company" value={<Money value={x.ctc} />} sub={<>Employer contributions <Money value={x.employer} /></>} />
        <Stat label="Overtime" value={`${x.ot_hours.toLocaleString('en-IN')} h`} sub={<><Money value={x.ot_amount} /> paid</>} />
        <Stat label="Joiners" value={x.joiners} sub="Joined in the period" />
        <Stat label="Exits" value={x.exits} sub="Last day in the period" />
        <Stat label="Average a month" value={<Money value={Math.round(x.net / Math.max(1, x.months_run))} />} sub="Net pay" />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section>
          <h4 className="mb-2 font-display font-semibold">From full salary to net pay</h4>
          <table className="w-full text-[14px]">
            <tbody>
              {rep.rows.filter((r) => r.total || r.amount !== 0).map((r) => (
                <tr key={r.step} className={cn('border-b', r.total && 'font-semibold')}>
                  <td className="w-48 py-1.5">{r.step}</td>
                  <td className="py-1.5">
                    <div className="h-2.5 rounded-sm" style={{ width: `${(Math.abs(r.amount) / max) * 100}%`, background: r.total ? 'var(--primary)' : r.amount < 0 ? 'var(--destructive)' : 'var(--chart-3)', opacity: r.total ? 1 : 0.7 }} />
                  </td>
                  <td className="w-36 py-1.5 text-right"><Money value={r.amount} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h4 className="mb-2 font-display font-semibold">Month by month</h4>
          <table className="w-full text-[14px]">
            <thead className="text-left text-[12px] text-muted-foreground">
              <tr><th className="pb-1 font-medium">Month</th><th className="pb-1 font-medium">Cost to company</th><th className="pb-1 text-right font-medium">Net pay</th><th className="pb-1 text-right font-medium">People</th></tr>
            </thead>
            <tbody>
              {x.trend.map((m) => (
                <tr key={m.ym} className="border-b">
                  <td className="w-32 py-1.5">
                    {m.month}
                    {m.state === 'Generated' && <span className="ml-1 text-[11px] text-warning-foreground dark:text-warning">draft</span>}
                  </td>
                  <td className="py-1.5 pr-3">
                    <div className="flex items-center gap-2">
                      <div className="h-2.5 min-w-16 flex-1 rounded-sm bg-muted">
                        <div className="h-2.5 rounded-sm bg-primary/70" style={{ width: `${(m.ctc / trendMax) * 100}%` }} />
                      </div>
                      <span className="w-24 text-right text-[12px] whitespace-nowrap text-muted-foreground"><Money value={m.ctc} /></span>
                    </div>
                  </td>
                  <td className="w-32 py-1.5 text-right"><Money value={m.net} /></td>
                  <td className="w-16 py-1.5 text-right num">{m.people}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
