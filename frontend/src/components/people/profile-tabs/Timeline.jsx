import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { exitName, istTime, longDate } from '@/utils';
import { formatINR } from '@ajpwer/shared';
import { BadgeCheck, LogIn, LogOut, TrendingUp, Workflow, FileText } from 'lucide-react';
import { experienceText } from '../../../pages/people/LetterPrint';
import { Chip, EmptyState, ErrorState, SkeletonRows } from '@/components/states';
import { Card, CardHeader } from '@/components/ui/card';
import { AuditDetail, actionLabel } from '../../../pages/setup/Audit';

/** A short kind for each audit action, with a colour, so the list scans at a glance. */
const KINDS = [
  [/designation/, 'Designation', 'info'],
  [/attendance|override|punch/, 'Attendance', 'warning'],
  [/salary|statutory|revis/, 'Salary', 'success'],
  [/advance|loan/, 'Advance', 'info'],
  [/face/, 'Face', 'info'],
  [/leave/, 'Leave', 'info'],
  [/exit|resign|settle|rejoin/, 'Exit', 'warning'],
  [/hold|held/, 'Salary hold', 'warning'],
  [/letter|offer/, 'Letter', 'muted'],
  [/pii|identity/, 'Identity', 'muted'],
];
const kindOf = (action) => {
  const k = KINDS.find(([re]) => re.test(action ?? ''));
  return k ? [k[1], k[2]] : ['Details', 'muted'];
};

const EVENT_STYLE = {
  JOINED: { icon: LogIn, colour: 'var(--viz-1, var(--primary))', label: 'Joined' },
  DESIGNATION: { icon: BadgeCheck, colour: 'var(--viz-2, var(--info))', label: 'Designation' },
  SALARY: { icon: TrendingUp, colour: 'var(--viz-3, var(--success))', label: 'Salary revision' },
  PAY_GROUP: { icon: Workflow, colour: 'var(--muted-foreground)', label: 'Pay group' },
  EXIT_NOTICE: { icon: FileText, colour: 'var(--warning)', label: 'Exit' },
  LAST_DAY: { icon: LogOut, colour: 'var(--destructive)', label: 'Last day' },
};

function eventText(ev) {
  switch (ev.kind) {
    case 'JOINED':
      return { title: `Joined as ${ev.designation}`, detail: [ev.department, ev.monthly_gross != null && `${formatINR(ev.monthly_gross)} a month gross`, ev.pay_group].filter(Boolean).join(' · ') };
    case 'DESIGNATION':
      return { title: `${ev.from} → ${ev.to}`, detail: 'Designation changed' };
    case 'SALARY':
      return {
        title: ev.from_gross != null ? `${formatINR(ev.from_gross)} → ${formatINR(ev.to_gross)} a month${ev.change_pct != null ? ` (${ev.change_pct > 0 ? '+' : ''}${ev.change_pct}%)` : ''}` : 'Salary revised',
        detail: ev.reason,
      };
    case 'PAY_GROUP':
      return { title: `${ev.from} → ${ev.to}`, detail: 'Moved to another pay group' };
    case 'EXIT_NOTICE':
      return { title: exitName(ev.reason), detail: 'Exit recorded' };
    case 'LAST_DAY':
      return { title: 'Last working day', detail: exitName(ev.reason) };
    default:
      return { title: ev.kind, detail: '' };
  }
}

/** The career in the company: roles held from–to, and every change in order, oldest first. */
function CareerJourney({ e }) {
  const q = useQuery({ queryKey: ['journey', e.id], queryFn: () => api.get(`/employees/${e.id}/journey`).then((r) => r.data) });
  if (q.isLoading) return <Card><SkeletonRows rows={5} /></Card>;
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  const j = q.data;
  return (
    <Card>
      <CardHeader
        title="Career journey"
        description={j.joined_on ? `Joined ${longDate(j.joined_on)}${j.last_day ? ` · left ${longDate(j.last_day)}` : ''} · ${j.service ? `${experienceText(j.service)} with the company` : ''}` : 'Not joined yet'}
      />
      <div className="grid gap-5 px-5 pb-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section>
          <h4 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">Roles held</h4>
          <table className="w-full text-[14px]">
            <thead>
              <tr className="border-b text-left text-[12px] text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Designation</th>
                <th className="py-1.5 pr-3 font-medium">From</th>
                <th className="py-1.5 pr-3 font-medium">To</th>
                <th className="py-1.5 font-medium">For</th>
              </tr>
            </thead>
            <tbody>
              {j.designations.map((p) => (
                <tr key={`${p.designation}-${p.from}`} className="border-b last:border-0">
                  <td className="py-2 pr-3 font-medium">{p.designation}</td>
                  <td className="py-2 pr-3 num">{longDate(p.from)}</td>
                  <td className="py-2 pr-3 num">{p.to ? longDate(p.to) : <span className="text-success">Now</span>}</td>
                  <td className="py-2 text-muted-foreground">{p.length ? experienceText(p.length) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h4 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">Timeline</h4>
          <ol className="relative ml-3 border-l">
            {j.events.map((ev, i) => {
              const style = EVENT_STYLE[ev.kind] ?? EVENT_STYLE.PAY_GROUP;
              const Icon = style.icon;
              const t = eventText(ev);
              return (
                <li key={`${ev.kind}-${ev.date}-${i}`} className="relative pb-4 pl-6 last:pb-0">
                  <span className="absolute -left-[13px] top-0 grid size-6 place-items-center rounded-full border bg-card" style={{ color: style.colour }}>
                    <Icon className="size-3.5" />
                  </span>
                  <div className="text-[12px] text-muted-foreground num">
                    {longDate(ev.date)} · {style.label}
                  </div>
                  <div className="text-[14px] font-medium">{t.title}</div>
                  {t.detail && <div className="text-[13px] text-muted-foreground">{t.detail}</div>}
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </Card>
  );
}

/** The career journey, then this person's full activity log, without searching the global log. */
export function TimelineTab({ e }) {
  return (
    <div className="flex flex-col gap-4">
      <CareerJourney e={e} />
      <ActivityLog e={e} />
    </div>
  );
}

function ActivityLog({ e }) {
  const q = useQuery({
    queryKey: ['timeline', e.id],
    queryFn: () => api.get(`/employees/${e.id}/timeline`).then((r) => r.data),
  });
  const explicitDesignationTimes = new Set((q.data ?? []).filter((event) => event.action === 'employee.designation_change').map((event) => event.at));
  const events = (q.data ?? []).flatMap((event) => {
    if (event.action !== 'employee.update' || !event.detail?.changes?.designation || !explicitDesignationTimes.has(event.at)) return [event];
    const { designation: _designation, ...changes } = event.detail.changes;
    return Object.keys(changes).length ? [{ ...event, detail: { ...event.detail, changes } }] : [];
  });
  return (
    <Card>
      <CardHeader title="Activity log" description="Every change recorded for this person, newest first, with who made it." />
      {q.isLoading ? (
        <SkeletonRows rows={6} cols={3} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !events.length ? (
        <EmptyState title="Nothing recorded yet" body="Changes appear here as they happen." />
      ) : (
        <div className="px-5 py-1">
          {events.map((a) => {
            const [label, tone] = kindOf(a.action);
            const designation =
              a.action === 'employee.designation_change'
                ? {
                    from: a.detail?.from,
                    to: a.detail?.to,
                    effective_on: a.detail?.effective_on,
                  }
                : a.detail?.changes?.designation;
            const title = designation
              ? 'Designation changed'
              : a.action === 'salary.edit'
                ? 'Salary revision corrected'
                : a.action === 'salary.delete'
                  ? 'Salary revision removed'
                  : actionLabel(a.action);
            return (
              <div key={a.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 border-b py-3 last:border-0">
                <span className="w-32 shrink-0 text-[12px] text-muted-foreground num">{istTime(a.at, true)}</span>
                <Chip tone={tone} className="min-w-24 justify-center">
                  {label}
                </Chip>
                <div className="min-w-0 flex-1 text-[14px]">
                  <div>{title}</div>
                  {designation ? (
                    <div className="mt-0.5 text-[13px] text-muted-foreground">
                      <span>{designation.from || 'Not provided'}</span> →{' '}
                      <span className="font-medium text-foreground">{designation.to || 'Not provided'}</span>
                      {designation.effective_on && ` · Effective ${longDate(designation.effective_on)}`}
                    </div>
                  ) : (
                    <AuditDetail detail={a.detail ?? {}} />
                  )}
                </div>
                <span className="text-[12px] text-muted-foreground">{a.actor}</span>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
