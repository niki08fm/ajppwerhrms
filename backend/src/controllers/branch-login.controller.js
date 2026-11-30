import { z } from 'zod';
import { BRANCH_ROLE } from '@ajpwer/shared';
import { prisma } from '../config/db.js';
import { invalidatePrincipal } from '../middleware/auth.js';
import { hashPassword } from '../services/auth.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { audit, who } from '../utils/audit.js';
import { AppError, notFound } from '../utils/errors.js';

/*
 * Branch logins, managed by HR. A branch login only adds new employees and sees the ones it
 * added. HR chooses the user ID and password and gives them to the branch; HR can reset the
 * password or disable the login, which ends its open sessions at once.
 */

const loginId = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'A user ID needs at least 3 characters')
  .max(60)
  .regex(/^[a-z0-9][a-z0-9._-]*$/, 'Use letters, numbers, dots, dashes or underscores, without spaces or @');
const password = z.string().min(8, 'A password needs at least 8 characters').max(128);

const createSchema = z.object({ name: z.string().trim().min(2).max(120), login: loginId, password }).strict();
const resetSchema = z.object({ password }).strict();

async function branchRole(db) {
  const role = await db.role.findFirst({ where: { name: BRANCH_ROLE, deleted_at: null } });
  if (!role) throw new AppError('INTERNAL', 'The Branch role is missing. Run the database migrations.', 500);
  return role;
}

const view = (u, added) => ({
  id: u.id,
  name: u.name,
  login: u.email,
  active: !u.deleted_at,
  created_at: u.created_at,
  last_login_at: u.last_login_at,
  employees_added: added ?? 0,
});

export const listBranchLogins = asyncHandler(async (_req, res) => {
  const role = await branchRole(prisma);
  const users = await prisma.appUser.findMany({ where: { role_id: role.id }, orderBy: [{ deleted_at: { sort: 'asc', nulls: 'first' } }, { name: 'asc' }] });
  const counts = users.length
    ? await prisma.employee.groupBy({ by: ['added_by_id'], where: { added_by_id: { in: users.map((u) => u.id) }, deleted_at: null }, _count: { _all: true } })
    : [];
  const added = new Map(counts.map((c) => [c.added_by_id, c._count._all]));
  res.json({ data: users.map((u) => view(u, added.get(u.id))) });
});

export const createBranchLogin = asyncHandler(async (req, res) => {
  const b = createSchema.parse(req.body);
  const { actor, ip } = who(req);
  if (await prisma.appUser.findFirst({ where: { email: b.login }, select: { id: true } })) {
    throw new AppError('CONFLICT', `The user ID "${b.login}" is already taken. Choose a different one.`, 409, 'login');
  }
  // Site tablets sign in from the same box: their IDs must not overlap.
  if (await prisma.site.findFirst({ where: { login: b.login }, select: { id: true } })) {
    throw new AppError('CONFLICT', `The user ID "${b.login}" is a site's tablet login. Choose a different one.`, 409, 'login');
  }
  const role = await branchRole(prisma);
  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.appUser.create({ data: { name: b.name, email: b.login, password_hash: await hashPassword(b.password), role_id: role.id } });
    await audit(tx, { actor, ip, action: 'branch_login.create', entity_type: 'app_user', entity_id: u.id, detail: { name: b.name, login: b.login } });
    return u;
  });
  res.status(201).json({ data: view(user, 0) });
});

async function mustLoadBranch(id) {
  const role = await branchRole(prisma);
  const u = await prisma.appUser.findFirst({ where: { id, role_id: role.id } });
  if (!u) throw notFound('That branch login');
  return u;
}

/** A new password from HR. Ends the branch's open sessions. */
export const resetBranchPassword = asyncHandler(async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const b = resetSchema.parse(req.body);
  const u = await mustLoadBranch(id);
  const { actor, ip } = who(req);
  await prisma.$transaction(async (tx) => {
    await tx.appUser.update({ where: { id: u.id }, data: { password_hash: await hashPassword(b.password), session_version: { increment: 1 } } });
    await audit(tx, { actor, ip, action: 'branch_login.reset_password', entity_type: 'app_user', entity_id: u.id, detail: { login: u.email } });
  });
  invalidatePrincipal(u.id);
  res.json({ data: { ok: true } });
});

/** Disable (signs it out at once) or enable a branch login. Employees it added stay as they are. */
export const setBranchActive = (active) =>
  asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const u = await mustLoadBranch(id);
    const { actor, ip } = who(req);
    await prisma.$transaction(async (tx) => {
      await tx.appUser.update({ where: { id: u.id }, data: { deleted_at: active ? null : new Date(), session_version: { increment: 1 } } });
      await audit(tx, { actor, ip, action: active ? 'branch_login.enable' : 'branch_login.disable', entity_type: 'app_user', entity_id: u.id, detail: { login: u.email } });
    });
    invalidatePrincipal(u.id);
    res.json({ data: { id: u.id, active } });
  });
