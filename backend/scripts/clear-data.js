/*
 * Clear the data, keep the setup.
 *
 * Removes every employee and everything recorded about them: offers, onboarding, documents,
 * letters, punches, attendance corrections, leave, payroll months and payslips, settlements,
 * held salary, loans and advances. Employee codes start again from AJ0001.
 *
 * Keeps all setup: company, logins and roles (HR and branch logins), departments, projects,
 * sites (and their tablet logins), shifts, holidays, pay groups, policies, salary structures,
 * statutory rates, PT slabs, tax regimes, loan and advance types, and saved views.
 * The audit log is kept unless --clear-audit is given.
 *
 * It cannot be undone. Take a database backup first.
 *
 *   Dry run (shows what would be removed, changes nothing):
 *     node --env-file-if-exists=../.env scripts/clear-data.js
 *   Clear:
 *     node --env-file-if-exists=../.env scripts/clear-data.js --yes
 */
import { PrismaClient } from '@prisma/client';

/** Tables holding people and what happened to them. Cleared. */
const DATA = [
  // People
  'employee', 'employee_identity', 'employee_statutory', 'employee_pay_group', 'employee_salary', 'employee_face',
  'offer', 'onboarding_task', 'document', 'exit_task', 'letter',
  // Attendance
  'punch', 'punch_session', 'punch_attempt', 'face_registration_authorization', 'face_exception',
  'attendance_override', 'manual_attendance_sheet', 'manual_attendance_sheet_row', 'site_change', 'site_transfer_request',
  'daily_aggregate',
  // Leave
  'leave_request', 'leave_adjustment', 'leave_balance',
  // Payroll and money
  'payroll_period', 'payroll_exclusion', 'payslip', 'payslip_line', 'adhoc_item', 'settlement',
  'salary_hold', 'held_pay', 'loan', 'advance', 'recovery_carry',
  // Working records
  'job', 'idempotency_key', 'login_attempt',
];

/** Setup. Never touched. */
const SETUP = [
  'company', 'role', 'app_user', 'saved_view', 'department', 'project', 'site', 'shift', 'holiday',
  'pay_group', 'pay_group_policy', 'policy', 'salary_structure', 'salary_component',
  'statutory_rates', 'pt_slab', 'tax_regime', 'tax_slab', 'loan_advance_type',
];

const args = new Set(process.argv.slice(2));
const confirmed = args.has('--yes');
const clearAudit = args.has('--clear-audit');
const prisma = new PrismaClient();

async function counts(tables) {
  const out = {};
  for (const t of tables) {
    const [r] = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "${t}"`);
    out[t] = r.n;
  }
  return out;
}

function print(title, rows) {
  console.log(`\n${title}`);
  for (const [t, n] of Object.entries(rows)) console.log(`  ${t.padEnd(34)} ${String(n).padStart(8)}`);
}

async function main() {
  const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`).map((r) => r.tablename);
  const missing = [...DATA, ...SETUP].filter((t) => !tables.includes(t));
  if (missing.length) throw new Error(`These tables are not in the database: ${missing.join(', ')}. Run the migrations first.`);
  const unknown = tables.filter((t) => t !== '_prisma_migrations' && t !== 'audit_log' && !DATA.includes(t) && !SETUP.includes(t));

  const clear = clearAudit ? [...DATA, 'audit_log'] : DATA;
  const before = await counts(clear);
  print('Will be CLEARED (rows now):', before);
  print('Will be KEPT (setup, rows now):', await counts(clearAudit ? SETUP : [...SETUP, 'audit_log']));
  if (unknown.length) console.log(`\nNot touched (not on either list): ${unknown.join(', ')}`);

  if (!confirmed) {
    console.log('\nDry run: nothing was changed. Take a backup, then run again with --yes to clear the data.');
    return;
  }

  await prisma.$transaction(async (tx) => {
    // Punches and the audit log refuse deletes unless the retention switch is on (as the retention job does).
    await tx.$executeRawUnsafe(`SET LOCAL ajpwer.retention = 'on'`);
    await tx.$executeRawUnsafe(`TRUNCATE ${clear.map((t) => `"${t}"`).join(', ')}`);
    await tx.auditLog.create({
      data: {
        actor: 'system:clear-data',
        action: 'data.clear',
        entity_type: 'database',
        detail: { cleared: before, audit_cleared: clearAudit, note: 'Employee and payroll data cleared; setup kept.' },
      },
    });
  }, { timeout: 120_000 });

  const after = await counts(clear);
  const left = Object.entries(after).filter(([t, n]) => n > 0 && t !== 'audit_log');
  console.log(`\nDone. Cleared ${Object.values(before).reduce((a, n) => a + n, 0)} rows from ${clear.length} tables; setup kept.`);
  if (left.length) console.log(`Unexpected rows left: ${left.map(([t, n]) => `${t} ${n}`).join(', ')}`);
  console.log('Restart the API so nothing cached from before is shown: sudo systemctl restart ajpwer-api');
}

main()
  .catch((e) => {
    console.error(`\nNothing was cleared: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
