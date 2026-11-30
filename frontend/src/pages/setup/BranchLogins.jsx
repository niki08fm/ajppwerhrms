import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Power } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, errorMessage } from '@/services/api';
import { useSession } from '@/context/SessionContext';
import { Mono, PageHeader } from '@/components/bits';
import { Chip, EmptyState, ErrorState, SkeletonRows } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';

/*
 * Branch logins: HR creates a user ID and password and gives them to the branch. A branch login
 * only adds new employees (with bank, statutory and salary details) and sees the ones it added.
 * It cannot edit or delete anything, or open any other screen.
 */

const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never');

export default function BranchLogins() {
  const { can } = useSession();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState(null);
  const list = useQuery({ queryKey: ['branch-logins'], queryFn: () => api.get('/branch-logins').then((r) => r.data), enabled: can('users.manage') });
  const toggle = useMutation({
    mutationFn: (u) => api.post(`/branch-logins/${u.id}/${u.active ? 'disable' : 'enable'}`),
    onSuccess: (_r, u) => {
      toast.success(u.active ? `${u.name} is disabled and signed out` : `${u.name} can sign in again`);
      qc.invalidateQueries({ queryKey: ['branch-logins'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!can('users.manage')) return <EmptyState title="Not available" body="Managing branch logins needs HR admin access." />;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Branch logins"
        description="Create a user ID and password for each branch. A branch can only add new employees with their bank, statutory and salary details, and see the people it added. It cannot edit, delete or see anything else."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New branch login
          </Button>
        }
      />
      <Card>
        {list.isLoading ? (
          <SkeletonRows rows={4} />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data.length ? (
          <EmptyState title="No branch logins yet" body="Create one, then give the user ID and password to the branch. They sign in on the same page as HR." />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table w-full">
              <thead>
                <tr>
                  <th>Branch</th>
                  <th>User ID</th>
                  <th className="text-right">Employees added</th>
                  <th>Last sign-in</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.data.map((u) => (
                  <tr key={u.id} className={u.active ? '' : 'text-muted-foreground'}>
                    <td className="font-medium">{u.name}</td>
                    <td><Mono>{u.login}</Mono></td>
                    <td className="text-right num">{u.employees_added}</td>
                    <td>{when(u.last_login_at)}</td>
                    <td><Chip tone={u.active ? 'success' : 'muted'}>{u.active ? 'Active' : 'Disabled'}</Chip></td>
                    <td className="text-right">
                      <div className="inline-flex gap-2">
                        <Button variant="outline" size="sm" disabled={!u.active} onClick={() => setResetting(u)}>
                          <KeyRound /> Reset password
                        </Button>
                        <Button variant="outline" size="sm" loading={toggle.isPending && toggle.variables?.id === u.id} onClick={() => toggle.mutate(u)}>
                          <Power /> {u.active ? 'Disable' : 'Enable'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && <CreateDialog onClose={() => setCreating(false)} />}
      {resetting && <ResetDialog user={resetting} onClose={() => setResetting(null)} />}
    </div>
  );
}

function CreateDialog({ onClose }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', login: '', password: '' });
  const [errors, setErrors] = useState({});
  const [made, setMade] = useState(null);
  const save = useMutation({
    mutationFn: () => api.post('/branch-logins', { name: f.name.trim(), login: f.login.trim().toLowerCase(), password: f.password }),
    onSuccess: (r) => {
      setMade({ ...r.data, password: f.password });
      qc.invalidateQueries({ queryKey: ['branch-logins'] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.field) setErrors({ [e.field]: e.message });
      else toast.error(errorMessage(e));
    },
  });
  const set = (k, v) => {
    setF((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const ok = f.name.trim().length >= 2 && /^[a-z0-9][a-z0-9._-]{2,59}$/.test(f.login.trim().toLowerCase()) && f.password.length >= 8;
  if (made) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()} title="Branch login created" description="Give these to the branch. The password is not shown again; you can reset it later." footer={<Button onClick={onClose}>Done</Button>}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[14px]">
          <dt className="text-muted-foreground">Branch</dt>
          <dd className="font-medium">{made.name}</dd>
          <dt className="text-muted-foreground">User ID</dt>
          <dd><Mono>{made.login}</Mono></dd>
          <dt className="text-muted-foreground">Password</dt>
          <dd><Mono>{made.password}</Mono></dd>
          <dt className="text-muted-foreground">Sign in at</dt>
          <dd>{window.location.origin}/login</dd>
        </dl>
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !save.isPending && onClose()}
      title="New branch login"
      description="The branch signs in with this user ID and password on the normal sign-in page."
      footer={
        <>
          <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={!ok} onClick={() => save.mutate()}>Create login</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Branch name" required error={errors.name}>{(id, inv) => <Input id={id} aria-invalid={inv} value={f.name} placeholder="For example: Vizag branch" onChange={(e) => set('name', e.target.value)} />}</Field>
        <Field label="User ID" required error={errors.login} hint="Letters, numbers, dots or dashes; no spaces or @. Not the same as a site tablet's login.">
          {(id, inv) => <Input id={id} aria-invalid={inv} value={f.login} autoComplete="off" placeholder="branch.vizag" onChange={(e) => set('login', e.target.value)} />}
        </Field>
        <Field label="Password" required error={errors.password} hint="At least 8 characters.">
          {(id, inv) => <Input id={id} aria-invalid={inv} type="text" autoComplete="new-password" value={f.password} onChange={(e) => set('password', e.target.value)} />}
        </Field>
      </div>
    </Dialog>
  );
}

function ResetDialog({ user, onClose }) {
  const [password, setPassword] = useState('');
  const save = useMutation({
    mutationFn: () => api.post(`/branch-logins/${user.id}/password`, { password }),
    onSuccess: () => {
      toast.success(`New password set for ${user.name}. They are signed out everywhere.`);
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !save.isPending && onClose()}
      title={`Reset password · ${user.name}`}
      description={`User ID ${user.login}. Setting a new password signs the branch out; give them the new one.`}
      footer={
        <>
          <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={password.length < 8} onClick={() => save.mutate()}>Set password</Button>
        </>
      }
    >
      <Field label="New password" required hint="At least 8 characters.">{(id) => <Input id={id} type="text" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
    </Dialog>
  );
}
