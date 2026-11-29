import { inr, toPaise } from '@/utils';
import { Field, Input, MoneyInput, Segmented } from '@/components/ui/form';
import { Switch } from '@/components/ui/overlay';

/**
 * Salary is typed as a yearly figure: annual gross or annual CTC. A gross is stored as
 * the monthly gross rounded up to whole rupees; a CTC is kept as typed and its gross worked out
 * (CTC less the employer's PF and ESI).
 */
export function agreement(mode, annualText) {
  const annual = toPaise(annualText) || 0;
  return { mode, amount: mode === 'GROSS' ? Math.ceil(annual / 1200) * 100 : annual };
}

/** The other way: what to show in the box for a stored agreement. */
export const annualText = (mode, amount, monthlyGross) => String(((mode === 'GROSS' ? monthlyGross ?? amount : amount) * (mode === 'GROSS' ? 12 : 1)) / 100);

export const MODE_OPTIONS = [
  { value: 'GROSS', label: 'Gross' },
  { value: 'CTC', label: 'CTC' },
];

/** "Agreed as" and the yearly amount, with the monthly figure under it. */
export function SalaryAmountFields({ mode, annual, onMode, onAnnual, error, label = 'Agreed as' }) {
  const a = toPaise(annual) || 0;
  const monthly = Math.ceil(a / 1200) * 100;
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{label}</span>
        <Segmented label={label} value={mode} onChange={onMode} options={MODE_OPTIONS} className="self-start" />
      </div>
      <Field
        label={mode === 'CTC' ? 'Annual CTC' : 'Annual gross'}
        required
        error={error}
        hint={a ? (mode === 'CTC' ? `${inr(monthly)} a month, PF and ESI included` : `${inr(monthly)} a month gross`) : 'A yearly figure'}
      >
        {(id, inv) => <MoneyInput id={id} aria-invalid={inv} value={annual} onChange={(e) => onAnnual(e.target.value)} />}
      </Field>
    </>
  );
}

/** The statutory choices made when someone is added; the defaults a new person starts with. */
export const STATUTORY_DEFAULTS = { pf_enabled: true, eps_enabled: true, esi_enabled: true, pt_applicable: true, pt_exempt_reason: '' };

/** What the create and offer endpoints take from the choices. ESI only when eligible. */
export function statutoryBody(v, preview) {
  return {
    pf_enabled: v.pf_enabled,
    eps_enabled: v.eps_enabled,
    esi_enabled: v.esi_enabled && (preview?.esi_within_ceiling ?? true),
    pt_applicable: v.pt_applicable,
    ...(v.pt_applicable ? {} : { pt_exempt_reason: v.pt_exempt_reason.trim() }),
  };
}

function Choice({ title, hint, checked, disabled, onChange, label, first }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${first ? '' : 'border-t pt-2'}`}>
      <span className={disabled ? 'opacity-60' : ''}>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-[12px] text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} label={label} />
    </div>
  );
}

/**
 * PF, EPS, ESI and professional tax for a new person. PF, EPS and PT start on. ESI starts on
 * and can be switched on only when the monthly gross is within the ESI ceiling; above it the
 * switch is off and locked. PT off needs a reason.
 */
export function StatutoryChoice({ value, onChange, preview, error }) {
  const eligible = preview ? preview.esi_within_ceiling !== false : null;
  const esiWage = preview?.esi_wage ?? preview?.gross;
  let esiHint = 'Can be on when the monthly gross is within the ESI ceiling';
  if (eligible === true) esiHint = `Eligible: gross${typeof esiWage === 'number' ? ` ${inr(esiWage)}` : ''} is within the ceiling${value.esi_enabled ? '' : '. Switched off'}`;
  else if (eligible === false) esiHint = 'Not eligible: monthly gross is above the ESI ceiling';
  return (
    <div className="flex flex-col gap-2 rounded-md border bg-card px-3 py-2.5">
      <Choice first title="Provident fund (PF)" hint="Employee and employer 12% of the PF wage" checked={value.pf_enabled} onChange={(v) => onChange('pf_enabled', v)} label="PF" />
      <Choice
        title="Pension (EPS)"
        hint={value.pf_enabled ? 'Part of the employer PF goes to the pension scheme' : 'Needs PF'}
        checked={value.pf_enabled && value.eps_enabled}
        disabled={!value.pf_enabled}
        onChange={(v) => onChange('eps_enabled', v)}
        label="EPS"
      />
      <Choice title="ESI" hint={esiHint} checked={eligible !== false && value.esi_enabled} disabled={eligible === false} onChange={(v) => onChange('esi_enabled', v)} label="ESI" />
      <Choice
        title="Professional tax (PT)"
        hint={value.pt_applicable ? 'Deducted by the state’s slabs' : 'Not deducted'}
        checked={value.pt_applicable}
        onChange={(v) => onChange('pt_applicable', v)}
        label="Professional tax"
      />
      {!value.pt_applicable && (
        <Field label="Why PT does not apply" required error={error}>
          {(id, inv) => <Input id={id} aria-invalid={inv} value={value.pt_exempt_reason} placeholder="For example: disability certificate" onChange={(e) => onChange('pt_exempt_reason', e.target.value)} />}
        </Field>
      )}
    </div>
  );
}
