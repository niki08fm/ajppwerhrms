import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, errorMessage } from '@/services/api';
import { useSession } from '@/context/SessionContext';
import { PageHeader } from '@/components/bits';
import { EmptyState, ErrorState, PermissionDenied, SkeletonRows } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';

/*
 * Designations, like departments: the list every employee form picks from, and what the notice
 * period policy is written against. Renaming one renames it for everyone holding it (now and in
 * their history); one held by anyone cannot be deleted.
 */

function refresh(qc) {
  for (const key of ['designations', 'lookups', 'people', 'employee', 'journey']) qc.invalidateQueries({ queryKey: [key] });
}

export default function Designations() {
  const { can } = useSession();
  const qc = useQueryClient();
  const manage = can('setup.write');
  const [editing, setEditing] = useState(null);
  const q = useQuery({ queryKey: ['designations'], queryFn: () => api.get('/designations').then((r) => r.data), enabled: can('people.read') });
  const remove = useMutation({
    mutationFn: (d) => api.del(`/designations/${d.id}`),
    onSuccess: (_r, d) => {
      toast.success(`"${d.name}" removed from the list.`);
      refresh(qc);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!can('people.read')) return <PermissionDenied message="You need employee viewing access to see designations." />;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Designations"
        description="The roles employees hold. Every employee form picks from this list, and the notice period policy is written against it. A change of designation is dated, so each person's journey shows from when to when they held each role."
        actions={
          manage && (
            <Button onClick={() => setEditing({})}>
              <Plus /> New designation
            </Button>
          )
        }
      />
      <Card>
        {q.isLoading ? (
          <SkeletonRows rows={5} />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data.length ? (
          <EmptyState title="No designations yet" body="Add the roles in your company, for example Helper, Electrician, Supervisor, Project Manager." />
        ) : (
          <table className="data-table w-full">
            <thead>
              <tr>
                <th>Designation</th>
                <th className="text-right">People now</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {q.data.map((d) => (
                <tr key={d.id}>
                  <td className="font-medium">{d.name}</td>
                  <td className="text-right num">{d.people}</td>
                  <td className="text-right">
                    {manage && (
                      <span className="inline-flex gap-1">
                        <Button size="icon" variant="ghost" aria-label={`Rename ${d.name}`} onClick={() => setEditing(d)}>
                          <Pencil />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete ${d.name}`}
                          disabled={d.people > 0 || remove.isPending}
                          title={d.people > 0 ? `${d.people} ${d.people === 1 ? 'person holds' : 'people hold'} it` : undefined}
                          onClick={() => remove.mutate(d)}
                        >
                          <Trash2 />
                        </Button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {editing && <EditDialog d={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EditDialog({ d, onClose }) {
  const qc = useQueryClient();
  const [name, setName] = useState(d.name ?? '');
  const [error, setError] = useState(null);
  const save = useMutation({
    mutationFn: () => (d.id ? api.patch(`/designations/${d.id}`, { name: name.trim() }) : api.post('/designations', { name: name.trim() })),
    onSuccess: (r) => {
      toast.success(d.id ? `Renamed to "${r.data.name}"${r.data.people ? ` for ${r.data.people} ${r.data.people === 1 ? 'person' : 'people'}` : ''}.` : `"${r.data.name}" added.`);
      refresh(qc);
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError && e.field ? e.message : errorMessage(e)),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !save.isPending && onClose()}
      title={d.id ? `Rename ${d.name}` : 'New designation'}
      description={d.id ? 'Everyone who holds it, now and in their history, shows the new name.' : undefined}
      footer={
        <>
          <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={name.trim().length < 2 || name.trim() === d.name} onClick={() => save.mutate()}>{d.id ? 'Rename' : 'Add'}</Button>
        </>
      }
    >
      <Field label="Designation" error={error}>
        {(id, inv) => <Input id={id} aria-invalid={inv} value={name} autoFocus placeholder="For example: Project Manager" onChange={(e) => { setName(e.target.value); setError(null); }} />}
      </Field>
    </Dialog>
  );
}
