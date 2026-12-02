import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, LogOut, UserPlus, Users } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/services/api';
import { useSession } from '@/context/SessionContext';
import { useLookups } from '@/hooks/useLookups';
import { cn } from '@/utils';
import { Mono } from '@/components/bits';
import { EmptyState, ErrorState, SkeletonRows } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/form';
import { SalaryPreviewPanel, useSalaryPreview } from '@/components/people/SalaryPreview';
import { agreement, SalaryAmountFields, StatutoryChoice } from '@/components/people/SalaryEntry';
import { DesignationSelect } from '@/components/people/DesignationSelect';

/*
 * The whole app for a branch login: add a new employee with everything at once (personal, job,
 * salary, statutory, identity and bank), and see the people this login added. Nothing can be
 * edited or deleted here; HR reviews each new person in onboarding.
 */

const PREVIEW_PATH = '/branch/salary-preview';
const STATUS_LABEL = { ONBOARDING: 'With HR for onboarding', ACTIVE: 'Active', NOTICE: 'Leaving', EXITED: 'Left', OFFER: 'Offer' };

const blank = () => ({
  name: '',
  gender: 'MALE',
  phone: '',
  dob: '',
  email: '',
  address: '',
  department_id: '',
  designation: '',
  pay_group_id: '',
  joined_on: '',
  structure_id: '',
  mode: 'GROSS',
  amount: '',
  pf_enabled: true,
  esi_enabled: true,
  pt_state: 'Andhra Pradesh',
  tax_regime_code: 'NEW',
  uan: '',
  esi_number: '',
  pan: '',
  aadhaar: '',
  bank_account: '',
  bank_ifsc: '',
  bank_name: '',
});

export default function BranchHome() {
  const { me } = useSession();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [tab, setTab] = useState('add');
  const mine = useQuery({ queryKey: ['branch-employees'], queryFn: () => api.get('/branch/employees').then((r) => r.data) });
  const signOut = async () => {
    await api.post('/auth/logout').catch(() => undefined);
    qc.clear();
    nav('/login');
  };
  return (
    <div className="min-h-[100svh] bg-background">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-card px-4 py-3 lg:px-8">
        <div className="flex items-center gap-2">
          <svg viewBox="0 0 32 32" className="size-7 text-primary" aria-hidden>
            <path d="M17.5 5 9 18h6l-1.5 9L23 13h-6.2L17.5 5z" fill="currentColor" />
          </svg>
          <div>
            <div className="font-display text-lg font-semibold leading-tight">AJPWER Workforce</div>
            <div className="text-[12px] text-muted-foreground">Branch · {me?.name}</div>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={signOut}>
          <LogOut /> Sign out
        </Button>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 lg:px-8">
        <div className="mb-5 flex gap-1 border-b" role="tablist" aria-label="Branch">
          {[
            ['add', 'Add employee', <UserPlus key="i" className="size-4" />],
            ['mine', `Employees I added${mine.data ? ` (${mine.data.length})` : ''}`, <Users key="i" className="size-4" />],
          ].map(([key, label, icon]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn('-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-[14px] font-medium', tab === key ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
        {tab === 'add' ? <AddEmployee onAdded={() => qc.invalidateQueries({ queryKey: ['branch-employees'] })} onShowList={() => setTab('mine')} /> : <MyEmployees q={mine} />}
      </main>
    </div>
  );
}

function AddEmployee({ onAdded, onShowList }) {
  const { data: lk } = useLookups();
  const [f, setF] = useState(blank);
  const [chosen, setChosen] = useState();
  const [errors, setErrors] = useState({});
  const [done, setDone] = useState(null);
  const set = (k, v) => {
    setF((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
    if (['mode', 'amount', 'structure_id', 'gender', 'pt_state', 'joined_on', 'pf_enabled', 'esi_enabled'].includes(k)) setChosen(undefined);
  };
  const previewArgs = { ...agreement(f.mode, f.amount), structure_id: f.structure_id, gender: f.gender, pt_state: f.pt_state, date: f.joined_on || undefined, pf_enabled: f.pf_enabled, esi_enabled: f.esi_enabled, chosen_gross: chosen };
  const pv = useSalaryPreview(previewArgs, !!f.structure_id, PREVIEW_PATH);
  const opt = (v) => (v.trim() ? v.trim() : undefined);
  const upper = (v) => (v.trim() ? v.trim().toUpperCase() : undefined);
  const create = useMutation({
    mutationFn: () =>
      api.post('/branch/employees', {
        name: f.name.trim(),
        gender: f.gender,
        phone: f.phone.trim(),
        dob: f.dob || undefined,
        email: opt(f.email),
        address: opt(f.address),
        department_id: f.department_id,
        designation: f.designation.trim(),
        pay_group_id: f.pay_group_id,
        joined_on: f.joined_on,
        pt_state: f.pt_state,
        tax_regime_code: f.tax_regime_code,
        pf_enabled: f.pf_enabled,
        esi_enabled: f.esi_enabled && (pv.data?.esi_within_ceiling ?? true),
        salary: { ...agreement(f.mode, f.amount), structure_id: f.structure_id, ...(chosen ? { chosen_gross: chosen } : {}) },
        identity: Object.fromEntries(
          Object.entries({
            uan: opt(f.uan),
            esi_number: opt(f.esi_number),
            pan: upper(f.pan),
            aadhaar: opt(f.aadhaar.replace(/\s/g, '')),
            bank_account: opt(f.bank_account.replace(/\s/g, '')),
            bank_ifsc: upper(f.bank_ifsc),
            bank_name: opt(f.bank_name),
          }).filter(([, v]) => v !== undefined),
        ),
      }),
    onSuccess: (r) => {
      setDone({ code: r.data.code, name: f.name.trim() });
      setF(blank());
      setChosen(undefined);
      setErrors({});
      onAdded();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.field) setErrors({ [e.field.replace(/^identity\./, '').replace(/^salary\./, '')]: e.message });
    },
  });
  const amount = agreement(f.mode, f.amount).amount;
  const ready = f.name.trim() && f.phone.trim() && f.designation.trim() && f.department_id && f.pay_group_id && f.structure_id && f.joined_on && amount > 0 && pv.data && !pv.isFetching && !pv.isInputPending && !pv.data?.solution?.approximate && !(pv.data?.solution?.ambiguous && !chosen);
  const text = (key, label, props = {}) => (
    <Field label={label} required={props.required} hint={props.hint} error={errors[key]} className={props.className}>
      {(id, inv) => <Input id={id} aria-invalid={inv} type={props.type ?? 'text'} inputMode={props.inputMode} maxLength={props.maxLength} value={f[key]} onChange={(e) => set(key, e.target.value)} placeholder={props.placeholder} />}
    </Field>
  );

  return (
    <div className="flex flex-col gap-4">
      {done && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-success/40 bg-success/10 px-4 py-3 text-[14px]" role="status">
          <CheckCircle2 className="size-5 text-success" />
          <span>
            <strong>{done.name}</strong> added as <Mono>{done.code}</Mono>. HR will review and complete onboarding. You can't change this record now.
          </span>
          <Button variant="outline" size="sm" className="ml-auto" onClick={onShowList}>
            See employees I added
          </Button>
        </div>
      )}
      {create.isError && !(create.error instanceof ApiError && create.error.field) && <ErrorState error={create.error} compact />}
      <p className="text-[14px] text-muted-foreground">Fill in everything before you add the employee. After that, only HR can make changes.</p>

      <Card>
        <CardHeader title="Personal details" />
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {text('name', 'Full name', { required: true })}
          <Field label="Gender">
            {(id) => (
              <Select id={id} value={f.gender} onChange={(e) => set('gender', e.target.value)}>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </Select>
            )}
          </Field>
          {text('phone', 'Phone', { required: true, inputMode: 'tel', maxLength: 15 })}
          {text('dob', 'Date of birth', { type: 'date' })}
          {text('email', 'Email', { type: 'email' })}
          {text('address', 'Address', { className: 'sm:col-span-2 lg:col-span-1' })}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Job" />
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Department" required error={errors.department_id}>
            {(id) => (
              <Select id={id} value={f.department_id} onChange={(e) => set('department_id', e.target.value)}>
                <option value="">Choose…</option>
                {lk?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Designation" required error={errors.designation}>
            {(id, inv) => <DesignationSelect id={id} invalid={inv} value={f.designation} onChange={(v) => set('designation', v)} />}
          </Field>
          <Field label="Pay group" required error={errors.pay_group_id}>
            {(id) => (
              <Select id={id} value={f.pay_group_id} onChange={(e) => set('pay_group_id', e.target.value)}>
                <option value="">Choose…</option>
                {lk?.pay_groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </Select>
            )}
          </Field>
          {text('joined_on', 'Joining date', { type: 'date', required: true })}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Salary" />
        <CardBody className="grid gap-4 lg:grid-cols-2">
          <div className="grid content-start gap-3 sm:grid-cols-2">
            <Field label="Salary structure" required className="sm:col-span-2" error={errors.structure_id}>
              {(id) => (
                <Select id={id} value={f.structure_id} onChange={(e) => set('structure_id', e.target.value)}>
                  <option value="">Choose a structure…</option>
                  {lk?.structures.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              )}
            </Field>
            <SalaryAmountFields label="Pay agreed as" mode={f.mode} annual={f.amount} onMode={(v) => set('mode', v)} onAnnual={(v) => set('amount', v)} error={errors.amount} />
          </div>
          <div className="rounded-md border bg-muted/30 p-3">
            <h4 className="mb-2 font-display font-semibold">Breakdown</h4>
            {f.structure_id ? (
              <SalaryPreviewPanel args={previewArgs} chosen={chosen} onChoose={setChosen} path={PREVIEW_PATH} compact />
            ) : (
              <p className="text-[14px] text-muted-foreground">Pick a salary structure to see the breakdown.</p>
            )}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Statutory" />
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-4">
            <StatutoryChoice pf={f.pf_enabled} onPf={(v) => set('pf_enabled', v)} preview={pv.data} />
          </div>
          <Field label="Professional tax state" hint="Where they work">
            {(id) => (
              <Select id={id} value={f.pt_state} onChange={(e) => set('pt_state', e.target.value)}>
                {lk?.pt_states.map((s) => <option key={s}>{s}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Tax regime">
            {(id) => (
              <Select id={id} value={f.tax_regime_code} onChange={(e) => set('tax_regime_code', e.target.value)}>
                <option value="NEW">New regime</option>
                <option value="OLD">Old regime</option>
              </Select>
            )}
          </Field>
          {text('uan', 'UAN', { inputMode: 'numeric', maxLength: 12, hint: '12 digits, if they have one' })}
          {text('esi_number', 'ESI number', { maxLength: 17 })}
          {text('pan', 'PAN', { maxLength: 10, placeholder: 'ABCDE1234F' })}
          {text('aadhaar', 'Aadhaar', { inputMode: 'numeric', maxLength: 14, hint: '12 digits' })}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Bank account" description="Salary is paid into this account." />
        <CardBody className="grid gap-3 sm:grid-cols-3">
          {text('bank_account', 'Account number', { inputMode: 'numeric', maxLength: 20 })}
          {text('bank_ifsc', 'IFSC', { maxLength: 11, placeholder: 'SBIN0001234' })}
          {text('bank_name', 'Bank name', { maxLength: 80 })}
        </CardBody>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-3 pb-8">
        <span className="text-[13px] text-muted-foreground">Fields marked * are required.</span>
        <Button size="lg" loading={create.isPending} disabled={!ready} onClick={() => create.mutate()}>
          <UserPlus /> Add employee
        </Button>
      </div>
    </div>
  );
}

function MyEmployees({ q }) {
  if (q.isLoading) return <SkeletonRows rows={6} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data.length) return <EmptyState title="No employees added yet" body="People you add appear here. HR reviews each one in onboarding." />;
  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="data-table w-full">
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Department</th>
              <th>Designation</th>
              <th>Joining date</th>
              <th>Status</th>
              <th>Added on</th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((e) => (
              <tr key={e.id}>
                <td><Mono>{e.code}</Mono></td>
                <td className="font-medium">{e.name}</td>
                <td>{e.department ?? '—'}</td>
                <td>{e.designation}</td>
                <td className="num">{e.joined_on}</td>
                <td>{STATUS_LABEL[e.status] ?? e.status}</td>
                <td className="num">{new Date(e.added_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t px-4 py-2 text-[13px] text-muted-foreground">Read only. Ask HR for any change.</p>
    </Card>
  );
}
