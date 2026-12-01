import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/db.js';
import { app, buildFixture, R } from './fixture.js';

let f;
beforeEach(async () => { f = await buildFixture(); });
afterAll(async () => { await prisma.$disconnect(); });

const newPerson = (extra = {}) => ({
  name: 'Lakshmi Devi',
  gender: 'FEMALE',
  phone: '9876500011',
  department_id: f.deptId,
  designation: 'Helper',
  pay_group_id: f.payGroupId,
  joined_on: '2026-09-01',
  pt_state: 'Andhra Pradesh',
  tax_regime_code: 'NEW',
  pf_enabled: true,
  eps_enabled: true,
  esi_enabled: true,
  salary: { mode: 'GROSS', amount: R(18000), structure_id: f.structureId },
  identity: { bank_account: '123456789012', bank_ifsc: 'SBIN0001234', bank_name: 'State Bank of India', uan: '100200300400', pan: 'ABCDE1234F' },
  ...extra,
});

async function branchAgent(login = 'branch.vizag', password = 'Branch-pass-1') {
  const made = await f.agent.post('/api/v1/branch-logins').send({ name: 'Vizag branch', login, password });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const agent = request.agent(app);
  const signIn = await agent.post('/api/v1/auth/login').send({ email: login, password });
  expect(signIn.status, JSON.stringify(signIn.body)).toBe(200);
  expect(signIn.body.data.permissions).toEqual(['people.create']);
  return { agent, id: made.body.data.id };
}

describe('Branch logins', () => {
  it('HR creates a login; the branch adds an employee with bank, statutory and salary, then sees only its own', async () => {
    const { agent } = await branchAgent();
    const preview = await agent.post('/api/v1/branch/salary-preview').send({ mode: 'GROSS', amount: R(18000), structure_id: f.structureId, gender: 'FEMALE', pt_state: 'Andhra Pradesh' });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);

    const added = await agent.post('/api/v1/branch/employees').send(newPerson({ status: 'ACTIVE' }));
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    // New employees are numbered AJPS0001, AJPS0002, …
    expect(added.body.data.code).toBe('AJPS0001');
    const next = await f.agent.post('/api/v1/employees').send(newPerson({ name: 'Ravi Teja', phone: '9876500012' }));
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    expect(next.body.data.code).toBe('AJPS0002');
    const e = await prisma.employee.findUniqueOrThrow({ where: { id: added.body.data.id }, include: { identity: true, statutory: true, salaries: true } });
    expect(e.status).toBe('ONBOARDING'); // HR reviews; a branch cannot make anyone active
    expect(e.identity).toMatchObject({ bank_last4: '9012', bank_ifsc: 'SBIN0001234', uan: '100200300400' });
    expect(e.statutory).toMatchObject({ pf_enabled: true, pt_state: 'Andhra Pradesh' });
    expect(e.salaries).toHaveLength(1);

    const mine = await agent.get('/api/v1/branch/employees');
    expect(mine.body.data.map((x) => x.id)).toEqual([e.id]); // HR's own addition is not in the branch's list
    expect(mine.body.data[0]).not.toHaveProperty('bank_last4');
    // HR's own additions and older people are not in the branch list.
    expect(Object.values(f.employees).some((id) => mine.body.data.some((x) => x.id === id))).toBe(false);

    const logins = await f.agent.get('/api/v1/branch-logins');
    expect(logins.body.data[0]).toMatchObject({ login: 'branch.vizag', active: true, employees_added: 1 });
  });

  it('a branch login can do nothing else: no lists, profiles, edits, deletes, settings or payroll', async () => {
    const { agent } = await branchAgent();
    const added = await agent.post('/api/v1/branch/employees').send(newPerson());
    const id = added.body.data.id;
    for (const [method, path, body] of [
      ['get', '/api/v1/employees'],
      ['get', `/api/v1/employees/${id}`],
      ['get', `/api/v1/employees/${f.employees.A}`],
      ['patch', `/api/v1/employees/${id}`, { designation: 'Supervisor' }],
      ['delete', `/api/v1/employees/${id}`],
      ['post', '/api/v1/employees', newPerson({ phone: '9876500099' })],
      ['patch', `/api/v1/employees/${id}/statutory`, { pf_enabled: false }],
      ['get', '/api/v1/payroll/periods'],
      ['get', '/api/v1/setup/pay-groups'],
      ['get', '/api/v1/branch-logins'],
      ['post', '/api/v1/branch-logins', { name: 'Another', login: 'branch.two', password: 'Branch-pass-2' }],
    ]) {
      const r = await agent[method](path).send(body ?? {});
      expect([401, 403, 404], `${method} ${path} → ${r.status}`).toContain(r.status);
    }
    // No peeking at an existing employee's pay through the preview.
    expect((await agent.post('/api/v1/branch/salary-preview').send({ employee_id: f.employees.A, mode: 'GROSS', amount: R(18000) })).status).toBe(403);
  });

  it('HR resets a password or disables a login: open sessions end at once', async () => {
    const { agent, id } = await branchAgent();
    expect((await agent.get('/api/v1/branch/employees')).status).toBe(200);
    expect((await f.agent.post(`/api/v1/branch-logins/${id}/password`).send({ password: 'Fresh-pass-22' })).status).toBe(200);
    expect((await agent.get('/api/v1/branch/employees')).status).toBe(401);
    const again = request.agent(app);
    expect((await again.post('/api/v1/auth/login').send({ email: 'branch.vizag', password: 'Fresh-pass-22' })).status).toBe(200);

    expect((await f.agent.post(`/api/v1/branch-logins/${id}/disable`)).status).toBe(200);
    expect((await again.get('/api/v1/branch/employees')).status).toBe(401);
    expect((await request.agent(app).post('/api/v1/auth/login').send({ email: 'branch.vizag', password: 'Fresh-pass-22' })).status).toBe(401);
    expect((await f.agent.post(`/api/v1/branch-logins/${id}/enable`)).status).toBe(200);
    expect((await request.agent(app).post('/api/v1/auth/login').send({ email: 'branch.vizag', password: 'Fresh-pass-22' })).status).toBe(200);
  });

  it('user IDs are checked: format, taken, or used by a site tablet', async () => {
    await branchAgent();
    expect((await f.agent.post('/api/v1/branch-logins').send({ name: 'Dup', login: 'Branch.Vizag', password: 'Branch-pass-1' })).status).toBe(409);
    expect((await f.agent.post('/api/v1/branch-logins').send({ name: 'Bad', login: 'has space', password: 'Branch-pass-1' })).status).toBe(422);
    expect((await f.agent.post('/api/v1/branch-logins').send({ name: 'Short pw', login: 'branch.x', password: 'short' })).status).toBe(422);
    const site = await prisma.site.findUniqueOrThrow({ where: { id: f.siteId } });
    expect((await f.agent.post('/api/v1/branch-logins').send({ name: 'Clash', login: site.login, password: 'Branch-pass-1' })).status).toBe(409);
  });
});
