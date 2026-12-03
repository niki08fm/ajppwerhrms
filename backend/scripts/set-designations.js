/*
 * Replace the designations list with the names in a file, one per line.
 *
 * - A name already in the list (matched ignoring case) is kept and given the file's spelling;
 *   everyone holding it, now and in their history, gets the new spelling too.
 * - A name not in the list is added.
 * - A line "OLD NAME -> NEW NAME" moves everyone holding OLD NAME (now and in their history) to
 *   NEW NAME, which must be in the list; OLD NAME is then removed from the list.
 * - Every other designation is removed from the list. Anyone still holding one keeps it on
 *   their record and is listed here, so HR can change them with Edit details.
 *
 *   Dry run (shows what would change, changes nothing):
 *     node --env-file-if-exists=../.env scripts/set-designations.js scripts/designations-ajpower.txt
 *   Apply:
 *     node --env-file-if-exists=../.env scripts/set-designations.js scripts/designations-ajpower.txt --yes
 */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const file = process.argv.slice(2).find((a) => !a.startsWith('--'));
const confirmed = process.argv.includes('--yes');
if (!file) {
  console.error('Give the file with the designations, one per line.');
  process.exit(1);
}
const clean = (s) => s.trim().replace(/\s+/g, ' ');
const wanted = [];
const moves = [];
for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
  if (line.includes('->')) {
    const [from, to] = line.split('->').map(clean);
    if (from && to) moves.push({ from, to });
    continue;
  }
  const name = clean(line);
  if (name && !wanted.some((w) => w.toLowerCase() === name.toLowerCase())) wanted.push(name);
}
for (const m of moves) {
  const target = wanted.find((w) => w.toLowerCase() === m.to.toLowerCase());
  if (!target) {
    console.error(`"${m.to}" (for "${m.from}") is not in the list. Add it as its own line first.`);
    process.exit(1);
  }
  m.to = target;
}
const prisma = new PrismaClient();

async function main() {
  const current = await prisma.designation.findMany({ where: { deleted_at: null }, orderBy: { name: 'asc' } });
  const byKey = new Map(current.map((d) => [d.name.toLowerCase(), d]));
  const keep = [];
  const add = [];
  for (const name of wanted) {
    const d = byKey.get(name.toLowerCase());
    if (d) keep.push({ d, name });
    else add.push(name);
  }
  const wantedKeys = new Set(wanted.map((w) => w.toLowerCase()));
  const remove = current.filter((d) => !wantedKeys.has(d.name.toLowerCase()));
  const moved = new Set(moves.map((m) => m.from.toLowerCase()));
  const movers = moves.length
    ? await prisma.employee.findMany({ where: { deleted_at: null, OR: moves.map((m) => ({ designation: { equals: m.from, mode: 'insensitive' } })) }, select: { code: true, name: true, designation: true }, orderBy: { code: 'asc' } })
    : [];
  const stillOld = remove.filter((d) => !moved.has(d.name.toLowerCase()));
  const holders = stillOld.length
    ? await prisma.employee.findMany({
        where: { deleted_at: null, status: { not: 'EXITED' }, OR: stillOld.map((d) => ({ designation: { equals: d.name, mode: 'insensitive' } })) },
        select: { code: true, name: true, designation: true },
        orderBy: { code: 'asc' },
      })
    : [];

  console.log(`\nThe list will have ${wanted.length} designations.`);
  console.log(`\nKept (${keep.length})${keep.some((k) => k.d.name !== k.name) ? ', with the new spelling' : ''}:`);
  for (const k of keep) console.log(`  ${k.d.name === k.name ? k.name : `${k.d.name}  →  ${k.name}`}`);
  console.log(`\nAdded (${add.length}):`);
  for (const a of add) console.log(`  ${a}`);
  console.log(`\nRemoved from the list (${remove.length}):`);
  for (const r of remove) console.log(`  ${r.name}`);
  if (movers.length) {
    console.log(`\nMoved to a designation in the list (${movers.length}):`);
    for (const h of movers) console.log(`  ${h.code}  ${h.name}  ${h.designation}  →  ${moves.find((m) => m.from.toLowerCase() === h.designation.trim().toLowerCase())?.to}`);
  }
  if (holders.length) {
    console.log(`\nStill holding a removed designation (${holders.length}) — change them with Edit details:`);
    for (const h of holders) console.log(`  ${h.code}  ${h.name}  (${h.designation})`);
  }
  if (!confirmed) {
    console.log('\nDry run: nothing was changed. Run again with --yes to apply.');
    return;
  }
  await prisma.$transaction(async (tx) => {
    for (const k of keep) {
      if (k.d.name === k.name) continue;
      await tx.designation.update({ where: { id: k.d.id }, data: { name: k.name } });
      await tx.employee.updateMany({ where: { designation: { equals: k.d.name, mode: 'insensitive' } }, data: { designation: k.name } });
      await tx.employeeDesignation.updateMany({ where: { designation: { equals: k.d.name, mode: 'insensitive' } }, data: { designation: k.name } });
    }
    for (const name of add) await tx.designation.create({ data: { name } });
    // Old spellings of a role in the list: everyone holding them, now and in their history, moves across.
    for (const m of moves) {
      await tx.employee.updateMany({ where: { designation: { equals: m.from, mode: 'insensitive' } }, data: { designation: m.to } });
      await tx.employeeDesignation.updateMany({ where: { designation: { equals: m.from, mode: 'insensitive' } }, data: { designation: m.to } });
    }
    if (remove.length) await tx.designation.updateMany({ where: { id: { in: remove.map((r) => r.id) } }, data: { deleted_at: new Date() } });
    await tx.auditLog.create({
      data: { actor: 'system:set-designations', action: 'designation.replace_list', entity_type: 'designation', detail: { kept: keep.map((k) => k.name), added: add, removed: remove.map((r) => r.name), moved: moves } },
    });
  });
  console.log(`\nDone. The list now has ${wanted.length} designations.`);
}

main()
  .catch((e) => {
    console.error(`\nNothing was changed: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
