import { useLookups } from '@/hooks/useLookups';
import { Select } from '@/components/ui/form';

/**
 * A designation from the Settings list. A value not in the list (an older record) still shows,
 * so nothing is lost; new ones are added under Settings → Designations.
 */
export function DesignationSelect({ id, value, onChange, invalid, className }) {
  const { data: lk } = useLookups();
  const list = lk?.designations ?? [];
  const known = !value || list.some((d) => d.toLowerCase() === value.toLowerCase());
  return (
    <Select id={id} aria-invalid={invalid} className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{list.length ? 'Choose…' : 'Add designations in Settings first'}</option>
      {!known && <option value={value}>{value}</option>}
      {list.map((d) => (
        <option key={d} value={d}>
          {d}
        </option>
      ))}
    </Select>
  );
}
