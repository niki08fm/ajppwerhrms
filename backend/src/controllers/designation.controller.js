import { z } from 'zod';
import { prisma } from '../config/db.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { audit, who } from '../utils/audit.js';
import { AppError, notFound } from '../utils/errors.js';

/*
 * Designations in Settings, like departments. Employees pick from this list. Renaming one
 * renames it for everyone who holds it now and in their history; one in use cannot be deleted.
 */

const nameSchema = z.object({ name: z.string().trim().min(2, 'At least two characters').max(80).transform((s) => s.replace(/\s+/g, ' ')) }).strict();
const id = z.string().uuid();

const inUse = async (db, name) => db.employee.count({ where: { deleted_at: null, status: { not: 'EXITED' }, designation: { equals: name, mode: 'insensitive' } } });

async function assertFree(db, name, exceptId) {
  const clash = await db.designation.findFirst({ where: { deleted_at: null, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  if (clash) throw new AppError('CONFLICT', `"${clash.name}" is already in the list.`, 409, 'name');
}

export const listDesignations = asyncHandler(async (_req, res) => {
  const rows = await prisma.designation.findMany({ where: { deleted_at: null }, orderBy: { name: 'asc' } });
  const counts = await prisma.employee.groupBy({ by: ['designation'], where: { deleted_at: null, status: { not: 'EXITED' } }, _count: { _all: true } });
  const byName = new Map();
  for (const c of counts) byName.set(c.designation.trim().toLowerCase(), (byName.get(c.designation.trim().toLowerCase()) ?? 0) + c._count._all);
  res.json({ data: rows.map((d) => ({ id: d.id, name: d.name, people: byName.get(d.name.toLowerCase()) ?? 0 })) });
});

export const createDesignation = asyncHandler(async (req, res) => {
  const b = nameSchema.parse(req.body);
  const { actor, ip } = who(req);
  const d = await prisma.$transaction(async (tx) => {
    await assertFree(tx, b.name);
    const made = await tx.designation.create({ data: { name: b.name } });
    await audit(tx, { actor, ip, action: 'designation.create', entity_type: 'designation', entity_id: made.id, detail: { name: made.name } });
    return made;
  });
  res.status(201).json({ data: { id: d.id, name: d.name, people: 0 } });
});

/** A rename applies to everyone who holds it, now and in their history (it is the same role). */
export const renameDesignation = asyncHandler(async (req, res) => {
  const designationId = id.parse(req.params.id);
  const b = nameSchema.parse(req.body);
  const { actor, ip } = who(req);
  const out = await prisma.$transaction(async (tx) => {
    const d = await tx.designation.findFirst({ where: { id: designationId, deleted_at: null } });
    if (!d) throw notFound('That designation');
    await assertFree(tx, b.name, d.id);
    await tx.designation.update({ where: { id: d.id }, data: { name: b.name } });
    const people = await tx.employee.updateMany({ where: { designation: { equals: d.name, mode: 'insensitive' } }, data: { designation: b.name } });
    await tx.employeeDesignation.updateMany({ where: { designation: { equals: d.name, mode: 'insensitive' } }, data: { designation: b.name } });
    await audit(tx, { actor, ip, action: 'designation.rename', entity_type: 'designation', entity_id: d.id, detail: { from: d.name, to: b.name, people: people.count } });
    return { id: d.id, name: b.name, people: people.count };
  });
  res.json({ data: out });
});

export const deleteDesignation = asyncHandler(async (req, res) => {
  const designationId = id.parse(req.params.id);
  const { actor, ip } = who(req);
  await prisma.$transaction(async (tx) => {
    const d = await tx.designation.findFirst({ where: { id: designationId, deleted_at: null } });
    if (!d) throw notFound('That designation');
    const n = await inUse(tx, d.name);
    if (n) throw new AppError('CONFLICT', `${n} ${n === 1 ? 'person holds' : 'people hold'} "${d.name}". Change their designation first.`, 409);
    await tx.designation.update({ where: { id: d.id }, data: { deleted_at: new Date() } });
    await audit(tx, { actor, ip, action: 'designation.delete', entity_type: 'designation', entity_id: d.id, detail: { name: d.name } });
  });
  res.json({ data: { ok: true } });
});
