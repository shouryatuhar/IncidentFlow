import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const app = createApp();

describe('Authentication API', () => {
  const testUser = {
    name: 'Auth Test User',
    email: `authtest_${Date.now()}@incidentflow.dev`,
    password: 'Password123!',
  };

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { contains: 'authtest_' } },
    });
    await prisma.$disconnect();
  });

  it('should register a new user successfully', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...testUser, role: 'ADMIN' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(testUser.email.toLowerCase());
    expect(res.body.data.user.role).toBe('ENGINEER');
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.token).toBeDefined();
  });

  it('does not grant admin privileges through public registration', async () => {
    const email = `authtest_admin_${Date.now()}@incidentflow.dev`;
    const res = await request(app).post('/api/auth/register').send({
      name: 'Privilege Test', email, password: 'Password123!', role: 'ADMIN',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('ENGINEER');
    expect((await prisma.user.findUnique({ where: { email } }))?.role).toBe('ENGINEER');
    const forbidden = await request(app).post('/api/services')
      .set('Authorization', `Bearer ${res.body.data.token}`)
      .send({ name: 'Forbidden service', description: 'Should not be created' });
    expect(forbidden.status).toBe(403);
  });

  it('should reject registration with duplicate email', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send(testUser);

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
  });

  it('should login an existing user with valid credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: testUser.email,
        password: testUser.password,
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeDefined();
    expect(res.body.data.user.email).toBe(testUser.email.toLowerCase());
  });

  it('should reject login with invalid credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: testUser.email,
        password: 'WrongPassword!',
      });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('should return current user for authenticated /api/auth/me', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: testUser.email,
        password: testUser.password,
      });

    const token = loginRes.body.data.token;

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.success).toBe(true);
    expect(meRes.body.data.email).toBe(testUser.email.toLowerCase());
    expect(meRes.body.data.name).toBe(testUser.name);
  });

  it('should reject unauthenticated request to /api/auth/me', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('should reject malformed bearer tokens', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-jwt');

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('should expose a request ID for tracing an API response', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('should expose bounded route-level request metrics', async () => {
    await request(app).get('/api/health');
    const res = await request(app).get('/api/metrics');

    expect(res.status).toBe(200);
    expect(res.body.requests).toEqual(expect.arrayContaining([
      expect.objectContaining({ route: 'GET /api/health 200', requests: expect.any(Number) }),
    ]));
  });
});
