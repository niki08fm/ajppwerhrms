import { MODEL_VERSION as FACE_MODEL_VERSION } from '@ajpwer/face';
import { EMPLOYEE_CODE_PREFIX, ONBOARDING_TASKS, POLICY_KINDS, POLICY_KIND_LABELS, POLICY_KIND_MISSING_WARNING } from '@ajpwer/shared';
import { pickPolicy } from '../calculations/index.js';
import { decryptPII, maskAccount, maskPan } from '../utils/crypto.js';
import { fromDbDate, n } from '../utils/dbDates.js';
import { payGroupRules, salaryOn } from './rules.service.js';

/** Next employee code: AJ0001, AJ0002, … */
/** The next code: AJPS0001, AJPS0002, … (deleted people's codes are never reused). */
export async function nextEmployeeCode(db) {
  const pattern = `^${EMPLOYEE_CODE_PREFIX}[0-9]+$`;
  const rows = await db.$queryRaw`
    SELECT MAX(NULLIF(regexp_replace(code, '\\D', '', 'g'), '')::int) AS max FROM employee WHERE code ~ ${pattern}`;
  const next = (rows[0]?.max ?? 0) + 1;
  return `${EMPLOYEE_CODE_PREFIX}${String(next).padStart(4, '0')}`;
}

export function loadEmployee(db, id) {
  return db.employee.findFirst({
    where: { id, deleted_at: null },
    include: {
      statutory: true,
      identity: true,
      department: { select: { id: true, name: true, colour: true } },
      pay_group: { select: { id: true, name: true, calendar_method: true, weekly_off: true } },
      faces: { where: { deleted_at: null }, select: { enrolled_at: true, consent_at: true, model_version: true, kind: true }, orderBy: { enrolled_at: 'asc' } },
      onboarding_tasks: true,
    },
  });
}

export function identityView(idn, full) {
  if (!idn) return { has_pan: false, has_aadhaar: false, has_bank: false, pan: null, aadhaar_masked: null, uan: null, esi_number: null, bank_account: null, bank_ifsc: null, bank_name: null };
  const pan = idn.pan_enc ? decryptPII(idn.pan_enc) : null;
  return {
    has_pan: !!idn.pan_enc,
    has_aadhaar: !!idn.aadhaar_enc,
    has_bank: !!(idn.bank_account_enc && idn.bank_ifsc),
    pan: full ? pan : maskPan(pan),
    aadhaar_masked: idn.aadhaar_masked,
    uan: idn.uan,
    esi_number: idn.esi_number,
    bank_account: full ? decryptPII(idn.bank_account_enc) : maskAccount(idn.bank_last4),
    bank_ifsc: idn.bank_ifsc,
    bank_name: idn.bank_name,
  };
}

export function onboardingView(tasks) {
  // Only current checklist steps count. Historical FACE rows remain as records,
  // but site registration is independent of employee activation.
  const items = ONBOARDING_TASKS.map((t) => {
    const row = tasks.find((x) => x.task_code === t.code);
    return { ...t, done_at: row?.done_at ?? null, done_by: row?.done_by ?? null };
  });
  const requiredLeft = items.filter((i) => i.required && !i.done_at).length;
  return { items, required_left: requiredLeft, done: items.filter((i) => i.done_at).length, total: items.length };
}

/**
 * Calendar, weekly off, shift and policies come from the pay group. The salary
 * structure belongs to the employee's salary effective on this date.
 */
export async function rulesThatApply(db, payGroupId, date, salaryStructureId = null) {
  const [rules, structure] = await Promise.all([
    payGroupRules(db, payGroupId),
    salaryStructureId ? db.salaryStructure.findUnique({ where: { id: salaryStructureId }, select: { id: true, name: true } }) : null,
  ]);
  const policies = POLICY_KINDS.map((kind) => {
    const p = pickPolicy(rules.policies, kind, date);
    return p
      ? { kind, label: POLICY_KIND_LABELS[kind], id: p.id, name: p.name, version: p.version, valid_from: p.valid_from, valid_to: p.valid_to, rules: p.rules, missing: null }
      : { kind, label: POLICY_KIND_LABELS[kind], id: null, name: null, version: null, valid_from: null, valid_to: null, rules: null, missing: POLICY_KIND_MISSING_WARNING[kind] };
  });
  return {
    pay_group: { id: rules.id, name: rules.name },
    calendar_method: rules.calendar_method,
    weekly_off: rules.weekly_off,
    shift: rules.shift,
    structure: structure ? { id: structure.id, name: structure.name } : null,
    policies,
  };
}

/** The date a profile is worked out as of: today, or the joining date while it is still ahead (today when none is set yet). */
export function asOfDate(e, today) {
  const joined = fromDbDate(e.joined_on);
  return joined && joined > today ? joined : today;
}

export async function employeeView(db, e, today, fullPii) {
  const salary = await salaryOn(db, e.id, asOfDate(e, today));
  return {
    id: e.id,
    code: e.code,
    name: e.name,
    dob: fromDbDate(e.dob),
    gender: e.gender,
    phone: e.phone,
    email: e.email,
    address: e.address,
    blood_group: e.blood_group,
    department: e.department,
    designation: e.designation,
    pay_group: e.pay_group,
    status: e.status,
    joined_on: fromDbDate(e.joined_on),
    resigned_on: fromDbDate(e.resigned_on),
    last_day: fromDbDate(e.last_day),
    exit_reason: e.exit_reason,
    activated_at: e.activated_at,
    updated_at: e.updated_at?.toISOString() ?? e.created_at.toISOString(),
    read_only: e.status === 'EXITED',
    identity: identityView(e.identity, fullPii),
    statutory: e.statutory
      ? {
          ...e.statutory,
          vpf_pct: Number(e.statutory.vpf_pct),
          esi_locked_until: fromDbDate(e.statutory.esi_locked_until),
          decl_80c: n(e.statutory.decl_80c),
          decl_80d: n(e.statutory.decl_80d),
          decl_rent_monthly: n(e.statutory.decl_rent_monthly),
          prev_employer_income: n(e.statutory.prev_employer_income ?? 0),
          prev_employer_tds: n(e.statutory.prev_employer_tds ?? 0),
        }
      : null,
    salary,
    face: faceStatus(e.faces),
    onboarding: onboardingView(e.onboarding_tasks),
  };
}

export async function markTask(db, employeeId, code, by) {
  await db.onboardingTask.upsert({
    where: { employee_id_task_code: { employee_id: employeeId, task_code: code } },
    update: { done_at: new Date(), done_by: by },
    create: { employee_id: employeeId, task_code: code, done_at: new Date(), done_by: by },
  });
}

/**
 * Face v2 status for the profile: enrolled only with a current-model template.
 * Someone with only old face-api templates must register once more.
 */
export function faceStatus(faces) {
  const current = faces.filter((f) => f.model_version === FACE_MODEL_VERSION);
  const registered = current.find((f) => f.kind === 'REGISTERED') ?? current[0];
  if (registered) {
    return { enrolled: true, enrolled_at: registered.enrolled_at, consent_at: registered.consent_at, model_version: FACE_MODEL_VERSION, templates: current.length, needs_registration: false };
  }
  return { enrolled: false, needs_registration: faces.length > 0, model_version: faces[0]?.model_version ?? null };
}
