import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { longDate } from '@/utils';
import { Money } from '@/components/bits';
import { ErrorState, SkeletonBlock } from '@/components/states';
import { PrintToolbar } from '@/components/PrintToolbar';
import { hasPaise } from '@/components/people/SalaryDisplay';

/** Printed from the letter's frozen snapshot — what was actually stated, not today's figures. */
/** "3 years 2 months 5 days", leaving out parts that are zero. */
export function experienceText(v) {
  const part = (n, one) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : null);
  return [part(v.years, 'year'), part(v.months, 'month'), part(v.days, 'day')].filter(Boolean).join(' ') || 'less than a day';
}

/** Mr. / Ms. and pronouns from the gender on the employee's record; neutral otherwise. */
function addressOf(gender) {
  if (gender === 'MALE') return { title: 'Mr. ', he: 'he', his: 'his', him: 'him', He: 'He', His: 'His' };
  if (gender === 'FEMALE') return { title: 'Ms. ', he: 'she', his: 'her', him: 'her', He: 'She', His: 'Her' };
  return { title: '', he: 'they', his: 'their', him: 'them', He: 'They', His: 'Their' };
}

/**
 * Experience certificate and relieving letter: the period of employment, every designation held
 * on its own line with its dates and length, the last designation and the total experience.
 */
function ExitLetterBody({ kind, s }) {
  const e = s.employee;
  const a = addressOf(e.gender);
  const name = `${a.title}${e.name}`;
  const lastDay = e.last_day ?? s.generated_on;
  const roles = s.roles?.length ? s.roles : [{ designation: e.designation, from: e.joined_on, to: lastDay, length: null }];
  const last = roles.at(-1);
  const total = s.service ? experienceText(s.service) : null;
  const positions = (
    <table className="my-5 w-full border-collapse text-[14px]">
      <thead>
        <tr className="border-y text-left text-[12px] uppercase tracking-wide">
          <th className="w-10 py-2 pr-2 font-semibold">No.</th>
          <th className="py-2 pr-4 font-semibold">Designation</th>
          <th className="py-2 pr-4 font-semibold">Period</th>
          <th className="py-2 text-right font-semibold">Duration</th>
        </tr>
      </thead>
      <tbody>
        {roles.map((r, i) => (
          <tr key={`${r.designation}-${r.from}`} className="border-b align-top">
            <td className="py-2 pr-2">{i + 1}.</td>
            <td className="py-2 pr-4 font-semibold">{r.designation}</td>
            <td className="whitespace-nowrap py-2 pr-4">
              {longDate(r.from)} to {longDate(r.to ?? lastDay)}
            </td>
            <td className="whitespace-nowrap py-2 text-right">{r.length ? experienceText(r.length) : ''}</td>
          </tr>
        ))}
      </tbody>
      {total && (
        <tfoot>
          <tr>
            <td />
            <td className="py-2 pr-4 font-semibold" colSpan={2}>
              Total experience with {s.company?.name ?? 'the company'}
            </td>
            <td className="whitespace-nowrap py-2 text-right font-semibold">{total}</td>
          </tr>
        </tfoot>
      )}
    </table>
  );

  if (kind === 'EXPERIENCE') {
    return (
      <>
        <h2 className="mt-8 text-center font-display text-lg font-semibold uppercase tracking-wide">Experience Certificate</h2>
        <p className="mt-6 font-semibold">To whom it may concern</p>
        <p className="mt-3 text-justify">
          This is to certify that <strong>{name}</strong> (Employee Code: {e.code}) was employed with <strong>{s.company?.name ?? 'the company'}</strong> from{' '}
          <strong>{longDate(e.joined_on)}</strong> to <strong>{longDate(lastDay)}</strong>
          {total ? <>, a total period of <strong>{total}</strong></> : null}, in the {e.department} department.
        </p>
        <p className="mt-3 text-justify">
          During {a.his} tenure with us, {a.he} {roles.length > 1 ? 'held the following positions' : 'held the following position'}:
        </p>
        {positions}
        <p className="text-justify">
          {a.His} last designation with the company was <strong>{last.designation}</strong>
          {roles.length > 1 ? <>, which {a.he} held from {longDate(last.from)}</> : null}.
        </p>
        <p className="mt-3 text-justify">This certificate is issued at the request of the employee for official purposes. We wish {a.him} every success in {a.his} future endeavours.</p>
      </>
    );
  }
  const resigned = e.exit_reason === 'RESIGNATION' && e.resigned_on;
  return (
    <>
      <h2 className="mt-8 text-center font-display text-lg font-semibold uppercase tracking-wide">Relieving Letter</h2>
      <p className="mt-6">Dear {name},</p>
      <p className="mt-3 text-justify">
        {resigned ? <>This is with reference to your resignation dated <strong>{longDate(e.resigned_on)}</strong>. Your resignation has been accepted, and you</> : 'You'} are relieved of your duties with{' '}
        <strong>{s.company?.name ?? 'the company'}</strong> with effect from the close of business on <strong>{longDate(lastDay)}</strong>. You have completed the exit formalities.
      </p>
      <p className="mt-3 text-justify">
        You were employed with us (Employee Code: {e.code}) in the {e.department} department from <strong>{longDate(e.joined_on)}</strong> to <strong>{longDate(lastDay)}</strong>, in the following{' '}
        {roles.length > 1 ? 'positions' : 'position'}:
      </p>
      {positions}
      <p className="text-justify">We thank you for your contribution to the company and wish you every success in your future endeavours.</p>
    </>
  );
}

export default function LetterPrint() {
  const { employeeId, letterId } = useParams();
  const q = useQuery({ queryKey: ['letter', letterId], queryFn: () => api.get(`/employees/${employeeId}/letters/${letterId}`).then((r) => r.data) });
  if (q.isLoading) return <SkeletonBlock className="m-6 h-96" />;
  if (q.isError) return <ErrorState error={q.error} />;
  const { kind, ref, issued_on, snapshot: s } = q.data;
  const first = s.employee.name.split(' ')[0];
  const date = longDate(issued_on ?? s.generated_on);
  const annualCost = s.salary?.annual_ctc;
  const salaryTable = s.salary && (
    <table className="my-4 w-full border text-[13px]">
      <thead>
        <tr className="border-b bg-muted/40">
          <th className="px-3 py-1.5 text-left">Component</th>
          <th className="px-3 py-1.5 text-right">Monthly</th>
          <th className="px-3 py-1.5 text-right">Annual</th>
        </tr>
      </thead>
      <tbody>
        {s.salary.components.map((c) => (
          <tr key={c.name} className="border-b">
            <td className="px-3 py-1">{c.name}</td>
            <td className="px-3 py-1 text-right">
              <Money value={c.amount} />
            </td>
            <td className="px-3 py-1 text-right">
              <Money value={c.amount * 12} />
            </td>
          </tr>
        ))}
        <tr className="border-b font-semibold">
          <td className="px-3 py-1">Gross salary</td>
          <td className="px-3 py-1 text-right">
            <Money value={s.salary.monthly_gross} />
          </td>
          <td className="px-3 py-1 text-right">
            <Money value={s.salary.monthly_gross * 12} />
          </td>
        </tr>
        {s.salary.yearly.map((c) => (
          <tr key={c.name} className="border-b">
            <td className="px-3 py-1">{c.name} (annual)</td>
            <td className="px-3 py-1 text-right">—</td>
            <td className="px-3 py-1 text-right">
              <Money value={c.amount} />
            </td>
          </tr>
        ))}
        <tr className="border-b">
          <td className="px-3 py-1">Employer PF, EDLI and admin</td>
          <td className="px-3 py-1 text-right">
            <Money value={s.salary.employer_pf} />
          </td>
          <td className="px-3 py-1 text-right">
            <Money value={s.salary.employer_pf * 12} />
          </td>
        </tr>
        {s.salary.employer_esi > 0 && (
          <tr className="border-b">
            <td className="px-3 py-1">Employer ESI</td>
            <td className="px-3 py-1 text-right">
              <Money value={s.salary.employer_esi} />
            </td>
            <td className="px-3 py-1 text-right">
              <Money value={s.salary.employer_esi * 12} />
            </td>
          </tr>
        )}
        <tr className="font-semibold">
          <td className="px-3 py-1">Cost to company</td>
          <td />
          <td className="px-3 py-1 text-right">
            <Money value={annualCost} paise={hasPaise(annualCost)} />
          </td>
        </tr>
      </tbody>
    </table>
  );
  return (
    <div className="mx-auto max-w-3xl p-6">
      <PrintToolbar backTo={`/people/${employeeId}?tab=letters`} />
      <article className="print-area rounded-lg border bg-card p-10 font-serif text-[14px] leading-relaxed">
        <header className="mb-8 border-b pb-4">
          <div className="font-display text-2xl font-semibold">{s.company?.name ?? 'AJ Power Engineering'}</div>
          <div className="text-[12px] text-muted-foreground">{s.company?.address}</div>
        </header>
        <div className="mb-6 flex justify-between text-[13px]">
          <span>Ref: {ref}</span>
          <span>{date}</span>
        </div>
        <p>
          {s.employee.name}
          {s.employee.address && (
            <>
              <br />
              {s.employee.address}
            </>
          )}
        </p>
        {kind === 'OFFER' && (
          <>
            <h2 className="my-6 text-center font-display text-lg font-semibold">Offer of employment</h2>
            <p>Dear {first},</p>
            <p className="mt-3">
              We are pleased to offer you the position of <strong>{s.employee.designation}</strong> in our {s.employee.department} department, in the {s.pay_group} pay group
              {s.offer?.join_by ?? s.employee.joined_on ? (
                <>
                  , with an expected joining date of <strong>{longDate(s.offer?.join_by ?? s.employee.joined_on)}</strong>.
                </>
              ) : (
                '. Your date of joining will be confirmed in your joining letter.'
              )}
            </p>
            <p className="mt-3">
              Your remuneration is {s.salary?.mode === 'CTC' ? 'an annual cost to company' : 'a monthly gross salary'} of{' '}
              <strong>
                <Money value={s.offer?.amount ?? s.salary?.amount} paise={s.salary?.mode === 'CTC' && hasPaise(s.offer?.amount ?? s.salary?.amount)} />
              </strong>
              , made up as follows:
            </p>
            {salaryTable}
            <p>
              Statutory deductions — provident fund, ESI where applicable, professional tax and income tax — are made as the law requires. Please confirm your acceptance by{' '}
              {longDate(s.offer?.valid_till ?? s.generated_on)}.
            </p>
          </>
        )}
        {kind === 'JOINING' && (
          <>
            <h2 className="my-6 text-center font-display text-lg font-semibold">Appointment letter</h2>
            <p>Dear {first},</p>
            <p className="mt-3">
              This confirms your appointment as <strong>{s.employee.designation}</strong> with effect from <strong>{longDate(s.employee.joined_on)}</strong>, employee code {s.employee.code}. Your
              attendance is recorded by face punch at our sites; your working rules — calendar, weekly off, shift and policies — are those of the {s.pay_group} pay group.
            </p>
            {salaryTable}
          </>
        )}
        {kind === 'REVISION' && (
          <>
            <h2 className="my-6 text-center font-display text-lg font-semibold">Revision of salary</h2>
            <p>Dear {first},</p>
            <p className="mt-3">We are pleased to inform you that your salary has been revised. Your revised remuneration is set out below.</p>
            {salaryTable}
          </>
        )}
        {(kind === 'RELIEVING' || kind === 'EXPERIENCE') && <ExitLetterBody kind={kind} s={s} />}
        <div className="mt-16">
          <p>For {s.company?.name ?? 'AJ Power Engineering'}</p>
          <p className="mt-14 font-semibold">Authorised Signatory</p>
          <p className="text-[13px] text-muted-foreground">Human Resources</p>
        </div>
      </article>
    </div>
  );
}
