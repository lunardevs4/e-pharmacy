import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/common/prisma/prisma.service';
import { csrfMiddleware } from './../src/common/middleware/csrf.middleware';
import { XssSanitizationPipe } from './../src/common/pipes/xss-sanitization.pipe';

describe('Live PostgreSQL + Redis E2E Suite', () => {
  let app: INestApplication<App>;
  let prismaService: PrismaService;

  const sessionCache = new Map<string, { token: string; headers: Record<string, string> }>();

  const loginAs = async (email: string, password = 'TestPass123!') => {
    const cached = sessionCache.get(email);
    if (cached) return cached;

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password });
    expect([200, 201]).toContain(res.status);
    const cookies = (res.headers['set-cookie'] as unknown as string[]) || [];
    const accessCookie = cookies.find((c) => c.startsWith('epharmacy_access='));
    const token = res.body?.data?.accessToken || (accessCookie ? accessCookie.split(';')[0].split('=')[1] : '');
    const csrfRes = await request(app.getHttpServer()).get('/api/v1/auth/csrf-token');
    const csrfCookies = (csrfRes.headers['set-cookie'] as unknown as string[]) || [];
    const csrfCookie = csrfCookies.find((c) => c.includes('csrf='));
    const csrfToken = csrfRes.body?.data?.csrfToken || '';
    const session = {
      token,
      headers: {
        Authorization: `Bearer ${token}`,
        Cookie: csrfCookie ? csrfCookie.split(';')[0] : '',
        'X-CSRF-Token': csrfToken,
      },
    };
    sessionCache.set(email, session);
    return session;
  };

  beforeAll(async () => {
    process.env.SMS_WEBHOOK_SECRET = 'live-test-webhook-secret';
    process.env.THROTTLE_LOGIN_LIMIT = '50';
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(csrfMiddleware);
    app.useGlobalPipes(
      new XssSanitizationPipe(),
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prismaService = app.get(PrismaService);
  });

  afterAll(async () => {
    delete process.env.SMS_WEBHOOK_SECRET;
    delete process.env.THROTTLE_LOGIN_LIMIT;
    await app.close();
  });

  it('PAT-T01, PAT-T02, PAT-T04, PAT-T06: live search returns in-stock Amoxicillin, handles case/spaces/XSS, excludes zero-stock & expired', async () => {
    const res1 = await request(app.getHttpServer())
      .get('/api/v1/search/medicines?query=Amoxicillin')
      .expect(200);
    const list1 = Array.isArray(res1.body?.data) ? res1.body.data : res1.body?.data?.data || [];
    expect(list1.some((i: any) => (i.medicine?.tradeName || i.tradeName || '').includes('Amoxicillin'))).toBe(true);

    const res2 = await request(app.getHttpServer())
      .get('/api/v1/search/medicines?query=%20%20amoxicillin%20%20')
      .expect(200);
    const list2 = Array.isArray(res2.body?.data) ? res2.body.data : res2.body?.data?.data || [];
    expect(list2.length).toBe(list1.length);

    // Zero-stock Paracetamol 500mg must not appear as available
    const zeroRes = await request(app.getHttpServer())
      .get('/api/v1/search/medicines?query=Paracetamol')
      .expect(200);
    const zeroList = Array.isArray(zeroRes.body?.data) ? zeroRes.body.data : zeroRes.body?.data?.data || [];
    expect(zeroList.length).toBe(0);

    // Expired Metformin 850mg must not appear as available
    const expRes = await request(app.getHttpServer())
      .get('/api/v1/search/medicines?query=Metformin')
      .expect(200);
    const expList = Array.isArray(expRes.body?.data) ? expRes.body.data : expRes.body?.data?.data || [];
    expect(expList.length).toBe(0);

    // Hostile XSS input must not 500
    const xssRes = await request(app.getHttpServer())
      .get('/api/v1/search/medicines?query=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
    expect([200, 400]).toContain(xssRes.status);
  });

  it('PAT-T15, PAT-T16, PHA-T10: reserve, cancel, over-reserve rejected, double-collect deducts once', async () => {
    const patient = await loginAs('patient@test.rw');
    const owner1 = await loginAs('owner1@test.rw');
    const prisma = prismaService.prisma;

    const p1 = await prisma.pharmacy.findFirstOrThrow({ where: { name: 'Kigali Central Test Pharmacy' } });
    const med = await prisma.medicine.findFirstOrThrow({ where: { tradeName: 'Amoxicillin 500mg' } });

    // Over-reserve (0 and -1)
    for (const qty of [0, -1]) {
      const bad = await request(app.getHttpServer())
        .post('/api/v1/reservations')
        .set(patient.headers)
        .send({ pharmacyId: p1.id, medicineId: med.id, quantity: qty });
      expect(bad.status).toBe(400);
    }

    // Reserve 2, then cancel
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/reservations')
      .set(patient.headers)
      .send({ pharmacyId: p1.id, medicineId: med.id, quantity: 2 })
      .expect(201);
    const resId = createRes.body.data.id;

    await request(app.getHttpServer())
      .patch(`/api/v1/reservations/${resId}/cancel`)
      .set(patient.headers)
      .expect(200);

    // Reserve 2 and collect twice -> stock drops by 2 only once
    const invBefore = await prisma.inventory.findFirstOrThrow({ where: { pharmacyId: p1.id, medicineId: med.id } });
    const createRes2 = await request(app.getHttpServer())
      .post('/api/v1/reservations')
      .set(patient.headers)
      .send({ pharmacyId: p1.id, medicineId: med.id, quantity: 2 })
      .expect(201);
    const resId2 = createRes2.body.data.id;

    await request(app.getHttpServer())
      .patch(`/api/v1/pharmacies/${p1.id}/reservations/${resId2}`)
      .set(owner1.headers)
      .send({ status: 'COLLECTED' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/pharmacies/${p1.id}/reservations/${resId2}`)
      .set(owner1.headers)
      .send({ status: 'COLLECTED' })
      .expect(200);

    const invAfter = await prisma.inventory.findFirstOrThrow({ where: { pharmacyId: p1.id, medicineId: med.id } });
    expect(invAfter.quantity).toBe(invBefore.quantity - 2);
  });

  it('PHA-T01, SEC-01, SEC-02: pending pharmacy blocked; Owner 2 blocked from P1 and cross-pharmacy IDOR', async () => {
    const owner1 = await loginAs('owner1@test.rw');
    const owner2 = await loginAs('owner2@test.rw');
    const prisma = prismaService.prisma;

    const p1 = await prisma.pharmacy.findFirstOrThrow({ where: { name: 'Kigali Central Test Pharmacy' } });
    const p2 = await prisma.pharmacy.findFirstOrThrow({ where: { name: 'Nyarugenge Test Pharmacy' } });
    const pending = await prisma.pharmacy.findFirstOrThrow({ where: { name: 'Pending Test Pharmacy' } });
    const med = await prisma.medicine.findFirstOrThrow({ where: { tradeName: 'Amoxicillin 500mg' } });
    const p1Inv = await prisma.inventory.findFirstOrThrow({ where: { pharmacyId: p1.id, medicineId: med.id } });

    // Pending pharmacy blocked
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacies/${pending.id}/inventory`)
      .set(owner1.headers)
      .send({ medicineId: med.id, quantity: 5, price: 1000 })
      .expect(403);

    // Owner 2 reading P1
    await request(app.getHttpServer())
      .get(`/api/v1/pharmacies/${p1.id}/inventory`)
      .set(owner2.headers)
      .expect(403);

    // Owner 2 sending P1 inventory ID under P2 URL
    const idorRes = await request(app.getHttpServer())
      .patch(`/api/v1/pharmacies/${p2.id}/inventory/${p1Inv.id}`)
      .set(owner2.headers)
      .send({ quantity: 999 });
    expect([403, 404]).toContain(idorRes.status);
  });

  it('SMS-T01, SMS-T02, SMS-T04: reminder create/edit/delete works; inbound-sms removed; forged webhook rejected', async () => {
    const patient = await loginAs('patient@test.rw');
    const med = await prismaService.prisma.medicine.findFirstOrThrow({ where: { tradeName: 'Amoxicillin 500mg' } });

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/reminders/schedules')
      .set(patient.headers)
      .send({
        medicineId: med.id,
        dosage: '500mg',
        startDate: '2026-12-27',
        endDate: '2026-12-31',
        timeOfDay: ['08:00'],
      })
      .expect(201);
    const schedId = createRes.body.data.id;

    await request(app.getHttpServer())
      .patch(`/api/v1/reminders/schedules/${schedId}`)
      .set(patient.headers)
      .send({ times: ['09:00'] })
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/v1/reminders/schedules/${schedId}`)
      .set(patient.headers)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/reminders/webhooks/delivery-status')
      .send({ id: 'msg-1', status: 'Delivered' })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/reminders/webhooks/inbound-sms')
      .send({ from: '+250788000001', text: 'YES' })
      .expect(404);
  });

  it('ADM-T07, GOV-T02, INS-T01: admin settings persist, gov summary has no PII, insurer 2 isolated from insurer 1', async () => {
    const admin = await loginAs('admin@test.rw');
    const gov = await loginAs('gov@test.rw');
    const insurer2 = await loginAs('insurer2@test.rw');
    const ins1 = await prismaService.prisma.insuranceProvider.findUniqueOrThrow({ where: { code: 'TESTINS1' } });

    await request(app.getHttpServer())
      .put('/api/v1/admin/settings')
      .set(admin.headers)
      .send({ sessionTimeout: 45, maintenanceMode: false })
      .expect(200);

    const getSettings = await request(app.getHttpServer())
      .get('/api/v1/admin/settings')
      .set(admin.headers)
      .expect(200);
    expect(getSettings.body.data.sessionTimeout).toBe(45);

    const govRes = await request(app.getHttpServer())
      .get('/api/v1/government/summary')
      .set(gov.headers)
      .expect(200);
    expect(JSON.stringify(govRes.body)).not.toMatch(/patient@test\.rw|\+250788000001/i);

    await request(app.getHttpServer())
      .get(`/api/v1/insurance/summary?insuranceId=${ins1.id}`)
      .set(insurer2.headers)
      .expect(403);
  });
});
