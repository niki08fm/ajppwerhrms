import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/db.js';
import { buildFixture } from './fixture.js';

// Person B joined on 1 January 2025 as an Electrician.
let f;
beforeEach(async () => { f = await buildFixture(); });
afterAll(async () => { await prisma.$disconnect(); });

const B = () => f.employees.B;
const patch = async (body) => {
  const now = (await f.agent.get(`/api/v1/employees/${B()}`)).body.data;
  return f.agent.patch(`/api/v1/employees/${B()}`).send({ updated_at: now.updated_at, ...body });
};

describe('Designations', () => {
  it('a list in Settings: added, matched ignoring case, renamed for everyone, and protected while held', async () => {
    const add = await f.agent.post('/api/v1/designations').send({ name: 'Project Manager' });
    expect(add.status, JSON.stringify(add.body)).toBe(201);
    expect((await f.agent.post('/api/v1/designations').send({ name: 'project manager' })).status).toBe(409);
    // Typed in another case, it is stored with the list's spelling.
    expect((await patch({ designation: 'project MANAGER', designation_effective_from: '2026-01-01' })).status).toBe(200);
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: B() } })).designation).toBe('Project Manager');

    const list = (await f.agent.get('/api/v1/designations')).body.data;
    const pm = list.find((d) => d.name === 'Project Manager');
    expect(pm.people).toBe(1);
    expect((await f.agent.get('/api/v1/lookups')).body.data.designations).toContain('Project Manager');
    expect((await f.agent.delete(`/api/v1/designations/${pm.id}`)).status).toBe(409);

    const renamed = await f.agent.patch(`/api/v1/designations/${pm.id}`).send({ name: 'Project Lead' });
    expect(renamed.status).toBe(200);
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: B() } })).designation).toBe('Project Lead');
    const journey = (await f.agent.get(`/api/v1/employees/${B()}/journey`)).body.data;
    expect(journey.designations.map((d) => d.designation)).toEqual(['Electrician', 'Project Lead']);
  });

  it('a change is dated: the journey shows each role from–to, and the experience letter lists them with the total', async () => {
    expect((await patch({ designation: 'Supervisor', designation_effective_from: '2026-01-01' })).status).toBe(200);
    // Before the current role started: refused.
    expect((await patch({ designation: 'Foreman', designation_effective_from: '2025-12-01' })).status).toBe(422);
    expect((await patch({ designation: 'Project Manager', designation_effective_from: '2026-06-01' })).status).toBe(200);

    const j = (await f.agent.get(`/api/v1/employees/${B()}/journey`)).body.data;
    expect(j.designations.map(({ designation, from, to }) => ({ designation, from, to }))).toEqual([
      { designation: 'Electrician', from: '2025-01-01', to: '2025-12-31' },
      { designation: 'Supervisor', from: '2026-01-01', to: '2026-05-31' },
      { designation: 'Project Manager', from: '2026-06-01', to: null },
    ]);
    expect(j.events.filter((e) => e.kind === 'DESIGNATION').map((e) => [e.date, e.from, e.to])).toEqual([
      ['2026-01-01', 'Electrician', 'Supervisor'],
      ['2026-06-01', 'Supervisor', 'Project Manager'],
    ]);
    expect(j.events[0]).toMatchObject({ kind: 'JOINED', date: '2025-01-01', designation: 'Electrician' });

    expect((await f.agent.post(`/api/v1/employees/${B()}/resign`).send({ resigned_on: '2026-08-01', last_day: '2026-08-31', exit_reason: 'RESIGNATION' })).status).toBe(200);
    const letter = await f.agent.post(`/api/v1/employees/${B()}/letters`).send({ kind: 'EXPERIENCE' });
    expect(letter.status, JSON.stringify(letter.body)).toBe(201);
    expect(letter.body.data.snapshot.roles.map(({ designation, from, to }) => ({ designation, from, to }))).toEqual([
      { designation: 'Electrician', from: '2025-01-01', to: '2025-12-31' },
      { designation: 'Supervisor', from: '2026-01-01', to: '2026-05-31' },
      { designation: 'Project Manager', from: '2026-06-01', to: '2026-08-31' },
    ]);
    // Each role's own length, both days counted.
    expect(letter.body.data.snapshot.roles.map((r) => [r.length.years, r.length.months, r.length.days])).toEqual([[1, 0, 0], [0, 5, 0], [0, 3, 0]]);
    expect(letter.body.data.snapshot.service).toMatchObject({ years: 1, months: 8 });
    const after = (await f.agent.get(`/api/v1/employees/${B()}/journey`)).body.data;
    expect(after.events.at(-1)).toMatchObject({ kind: 'LAST_DAY', date: '2026-08-31' });
  });
});
