import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/common/prisma/prisma.service';
import { csrfMiddleware } from './../src/common/middleware/csrf.middleware';
import { XssSanitizationPipe } from './../src/common/pipes/xss-sanitization.pipe';
import { UserRole } from '@generated/prisma';

describe('Security, Tenant Isolation, and Permissions (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  const p1Id = '11111111-1111-4111-8111-111111111111';
  const p2Id = '22222222-2222-4222-8222-222222222222';
  const ownerAId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ownerBId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const pharmacistAId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const patientAUserId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const patientBUserId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const patientAId = 'd1111111-1111-4111-8111-111111111111';
  const patientBId = 'e2222222-2222-4222-8222-222222222222';
  const insurerAUserId = 'f1111111-1111-4111-8111-111111111111';
  const insurerBUserId = 'f2222222-2222-4222-8222-222222222222';
  const insurerAId = 'a1111111-1111-4111-8111-111111111111';
  const insurerBId = 'a2222222-2222-4222-8222-222222222222';
  const adminUserId = '99999999-9999-4999-8999-999999999999';

  const p1InventoryId = '33333333-3333-4333-8333-333333333333';
  const p1ReservationId = '44444444-4444-4444-8444-444444444444';
  const p1PrescriptionId = '55555555-5555-4555-8555-555555555555';
  const p1ScheduleId = '66666666-6666-4666-8666-666666666666';
  const claimAId = '77777777-7777-4777-8777-777777777777';
  const insuredPatAId = '88888888-8888-4888-8888-888888888888';
  const medicineId = '12121212-1212-4121-8121-121212121212';

  const tokenFor = (role: UserRole, userId: string) =>
    jwtService.sign({
      sub: userId,
      email: `${role.toLowerCase()}@example.com`,
      role,
      permissions: [],
    });

  const getCsrfHeaders = async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/auth/csrf-token');
    const cookies = (res.headers['set-cookie'] as unknown as string[]) || [];
    const csrfCookie = cookies.find((c) => c.includes('csrf='));
    const token = res.body?.data?.csrfToken || '';
    return {
      Cookie: csrfCookie ? csrfCookie.split(';')[0] : '',
      'X-CSRF-Token': token,
    };
  };

  const mockPrisma = {
    user: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === ownerAId) return Promise.resolve({ id: ownerAId, role: UserRole.PHARMACY_OWNER, isActive: true, firstLogin: false });
        if (where?.id === ownerBId) return Promise.resolve({ id: ownerBId, role: UserRole.PHARMACY_OWNER, isActive: true, firstLogin: false });
        if (where?.id === pharmacistAId) return Promise.resolve({ id: pharmacistAId, role: UserRole.PHARMACIST, isActive: true, firstLogin: false });
        if (where?.id === patientAUserId) return Promise.resolve({ id: patientAUserId, role: UserRole.PATIENT, isActive: true, firstLogin: false });
        if (where?.id === patientBUserId) return Promise.resolve({ id: patientBUserId, role: UserRole.PATIENT, isActive: true, firstLogin: false });
        if (where?.id === insurerAUserId) return Promise.resolve({ id: insurerAUserId, role: UserRole.INSURANCE, isActive: true, firstLogin: false });
        if (where?.id === insurerBUserId) return Promise.resolve({ id: insurerBUserId, role: UserRole.INSURANCE, isActive: true, firstLogin: false });
        if (where?.id === adminUserId) return Promise.resolve({ id: adminUserId, role: UserRole.ADMIN, isActive: true, firstLogin: false });
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    pharmacy: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === p1Id) return Promise.resolve({ id: p1Id, ownerId: ownerAId, name: 'Pharmacy 1', status: 'APPROVED', isActive: true, deletedAt: null });
        if (where?.id === p2Id) return Promise.resolve({ id: p2Id, ownerId: ownerBId, name: 'Pharmacy 2', status: 'APPROVED', isActive: true, deletedAt: null });
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn().mockResolvedValue({}),
    },
    pharmacyEmployee: {
      findFirst: jest.fn(({ where }: any) => {
        if (where?.userId === pharmacistAId && where?.pharmacyId === p1Id) {
          return Promise.resolve({ id: 'emp-1', userId: pharmacistAId, pharmacyId: p1Id, role: 'PHARMACIST' });
        }
        return Promise.resolve(null);
      }),
      findUnique: jest.fn(({ where }: any) => {
        const key = where?.pharmacyId_userId;
        if (key?.userId === pharmacistAId && key?.pharmacyId === p1Id) {
          return Promise.resolve({ id: 'emp-1', userId: pharmacistAId, pharmacyId: p1Id, role: 'PHARMACIST' });
        }
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    pharmacySettings: {
      findUnique: jest.fn().mockResolvedValue({ pharmacyId: p1Id, lowStockThreshold: 10 }),
      upsert: jest.fn().mockResolvedValue({ pharmacyId: p1Id }),
    },
    patient: {
      findFirst: jest.fn(({ where }: any) => {
        if (where?.userId === patientAUserId) return Promise.resolve({ id: patientAId, userId: patientAUserId });
        if (where?.userId === patientBUserId) return Promise.resolve({ id: patientBId, userId: patientBUserId });
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    inventory: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === p1InventoryId) {
          return Promise.resolve({ id: p1InventoryId, pharmacyId: p1Id, medicineId, quantity: 50, price: 1000, deletedAt: null });
        }
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({ id: p1InventoryId, pharmacyId: p1Id }),
      create: jest.fn().mockResolvedValue({}),
    },
    reservation: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === p1ReservationId && (!where?.pharmacyId || where.pharmacyId === p1Id)) {
          return Promise.resolve({ id: p1ReservationId, pharmacyId: p1Id, patientId: patientAId, medicineId, quantity: 1, status: 'PENDING' });
        }
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({}),
    },
    prescription: {
      findFirst: jest.fn(({ where }: any) => {
        if (where?.documentUrl === '/uploads/prescriptions/test-rx.pdf') {
          return Promise.resolve({
            id: p1PrescriptionId,
            pharmacyId: p1Id,
            patient: { userId: patientAUserId },
            pharmacy: { ownerId: ownerAId },
          });
        }
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({}),
    },
    reminderSchedule: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === p1ScheduleId) {
          return Promise.resolve({ id: p1ScheduleId, patientId: patientAId, medicineId, dosage: '500mg' });
        }
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    reminderLog: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    auditLog: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({}),
    },
    insuranceProvider: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === insurerAId || where?.userId === insurerAUserId) {
          return Promise.resolve({ id: insurerAId, userId: insurerAUserId, name: 'Insurer A', code: 'INSA' });
        }
        if (where?.id === insurerBId || where?.userId === insurerBUserId) {
          return Promise.resolve({ id: insurerBId, userId: insurerBUserId, name: 'Insurer B', code: 'INSB' });
        }
        return Promise.resolve(null);
      }),
      findFirst: jest.fn(({ where }: any) => {
        if (where?.userId === insurerAUserId) return Promise.resolve({ id: insurerAId, userId: insurerAUserId, name: 'Insurer A', code: 'INSA' });
        if (where?.userId === insurerBUserId) return Promise.resolve({ id: insurerBId, userId: insurerBUserId, name: 'Insurer B', code: 'INSB' });
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    insuranceClaim: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === claimAId) {
          return Promise.resolve({ id: claimAId, insuranceId: insurerAId, pharmacyId: p1Id, status: 'PENDING', totalAmount: 1000, insuranceAmount: 800, patientAmount: 200 });
        }
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      aggregate: jest.fn().mockResolvedValue({ _sum: { totalAmount: 0, insuranceAmount: 0 } }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    insuredPatient: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === insuredPatAId) {
          return Promise.resolve({ id: insuredPatAId, insuranceId: insurerAId, policyNumber: 'POL-A-1', fullName: 'Patient A' });
        }
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn().mockResolvedValue({}),
    },
    insuranceMedicineTariff: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    pharmacyInsuranceAgreement: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  beforeAll(async () => {
    process.env.SMS_WEBHOOK_SECRET = 'test-webhook-secret-12345';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        onModuleInit: jest.fn(),
        onModuleDestroy: jest.fn(),
        prisma: mockPrisma,
      })
      .compile();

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
    jwtService = moduleFixture.get(JwtService);
  });

  afterAll(async () => {
    delete process.env.SMS_WEBHOOK_SECRET;
    await app.close();
  });

  describe('SEC-01: Read another pharmacy', () => {
    it('blocks Owner B from reading all P1 GET endpoints', async () => {
      const ownerBToken = tokenFor(UserRole.PHARMACY_OWNER, ownerBId);
      const endpoints = [
        `/api/v1/pharmacies/${p1Id}/employees`,
        `/api/v1/pharmacies/${p1Id}/settings`,
        `/api/v1/pharmacies/${p1Id}/patients`,
        `/api/v1/pharmacies/${p1Id}/inventory`,
        `/api/v1/pharmacies/${p1Id}/inventory/${p1InventoryId}`,
        `/api/v1/pharmacies/${p1Id}/reservations`,
        `/api/v1/pharmacies/${p1Id}/prescriptions`,
        `/api/v1/reports/pharmacy/${p1Id}`,
        `/api/v1/audit-logs/pharmacy/${p1Id}`,
      ];

      for (const url of endpoints) {
        const res = await request(app.getHttpServer())
          .get(url)
          .set('Authorization', `Bearer ${ownerBToken}`);
        expect([403, 404]).toContain(res.status);
      }
    });
  });

  describe('SEC-02: Change another pharmacy & cross-pharmacy record IDs', () => {
    it('blocks Owner B from mutating P1 directly', async () => {
      const ownerBToken = tokenFor(UserRole.PHARMACY_OWNER, ownerBId);
      const csrf = await getCsrfHeaders();

      const patchRes = await request(app.getHttpServer())
        .patch(`/api/v1/pharmacies/${p1Id}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set(csrf)
        .send({ phone: '+250788000000' });
      expect([403, 404]).toContain(patchRes.status);

      const postInv = await request(app.getHttpServer())
        .post(`/api/v1/pharmacies/${p1Id}/inventory`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set(csrf)
        .send({ medicineId, quantity: 10, price: 500 });
      expect([403, 404]).toContain(postInv.status);

      const patchSettings = await request(app.getHttpServer())
        .patch(`/api/v1/pharmacies/${p1Id}/settings`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set(csrf)
        .send({ lowStockThreshold: 5 });
      expect([403, 404]).toContain(patchSettings.status);
    });

    it('blocks Owner B from accessing/mutating P1 inventory ID under P2 URL', async () => {
      const ownerBToken = tokenFor(UserRole.PHARMACY_OWNER, ownerBId);
      const csrf = await getCsrfHeaders();

      const getRes = await request(app.getHttpServer())
        .get(`/api/v1/pharmacies/${p2Id}/inventory/${p1InventoryId}`)
        .set('Authorization', `Bearer ${ownerBToken}`);
      expect([403, 404]).toContain(getRes.status);

      const patchRes = await request(app.getHttpServer())
        .patch(`/api/v1/pharmacies/${p2Id}/inventory/${p1InventoryId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set(csrf)
        .send({ quantity: 999 });
      expect([403, 404]).toContain(patchRes.status);

      const delRes = await request(app.getHttpServer())
        .delete(`/api/v1/pharmacies/${p2Id}/inventory/${p1InventoryId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set(csrf);
      expect([403, 404]).toContain(delRes.status);
    });
  });

  describe('SEC-03: Patient / anonymous cannot reach staff functions or other patients data', () => {
    it('blocks anonymous and patient access to staff/admin/insurance routes', async () => {
      const patientBToken = tokenFor(UserRole.PATIENT, patientBUserId);
      const csrf = await getCsrfHeaders();

      await request(app.getHttpServer()).get('/api/v1/users').expect(401);
      await request(app.getHttpServer())
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${patientBToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/audit-logs')
        .set('Authorization', `Bearer ${patientBToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/insurance/claims')
        .set('Authorization', `Bearer ${patientBToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/v1/reservations/${p1ReservationId}/cancel`)
        .set('Authorization', `Bearer ${patientBToken}`)
        .set(csrf)
        .expect(403);

      const remRes = await request(app.getHttpServer())
        .patch(`/api/v1/reminders/schedules/${p1ScheduleId}`)
        .set('Authorization', `Bearer ${patientBToken}`)
        .set(csrf)
        .send({ isActive: false });
      expect([403, 404]).toContain(remRes.status);
    });
  });

  describe('SEC-03b: Protected /uploads file access', () => {
    const fs = require('fs');
    const path = require('path');
    const rxPath = path.join(process.cwd(), 'uploads', 'prescriptions', 'test-rx.pdf');

    beforeAll(() => {
      fs.mkdirSync(path.dirname(rxPath), { recursive: true });
      fs.writeFileSync(rxPath, '%PDF-1.4 synthetic test');
    });

    afterAll(() => {
      if (fs.existsSync(rxPath)) fs.unlinkSync(rxPath);
    });

    it('blocks anonymous, wrong patient, and wrong pharmacy; allows owning patient and authorized pharmacy staff', async () => {
      const patientAToken = tokenFor(UserRole.PATIENT, patientAUserId);
      const patientBToken = tokenFor(UserRole.PATIENT, patientBUserId);
      const ownerBToken = tokenFor(UserRole.PHARMACY_OWNER, ownerBId);
      const pharmacistAToken = tokenFor(UserRole.PHARMACIST, pharmacistAId);

      await request(app.getHttpServer())
        .get('/uploads/prescriptions/test-rx.pdf')
        .expect(401);

      await request(app.getHttpServer())
        .get('/uploads/prescriptions/test-rx.pdf')
        .set('Authorization', `Bearer ${patientBToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/uploads/prescriptions/test-rx.pdf')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/uploads/prescriptions/test-rx.pdf')
        .set('Authorization', `Bearer ${patientAToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .get('/uploads/prescriptions/test-rx.pdf')
        .set('Authorization', `Bearer ${pharmacistAToken}`)
        .expect(200);
    });
  });

  describe('SEC-04: Pharmacist permissions on staff management and audit logs', () => {
    it('denies pharmacist on staff management and allows on pharmacy audit logs', async () => {
      const pharmacistToken = tokenFor(UserRole.PHARMACIST, pharmacistAId);
      const ownerAToken = tokenFor(UserRole.PHARMACY_OWNER, ownerAId);
      const csrf = await getCsrfHeaders();

      await request(app.getHttpServer())
        .get(`/api/v1/pharmacies/${p1Id}/employees`)
        .set('Authorization', `Bearer ${pharmacistToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .post(`/api/v1/pharmacies/${p1Id}/employees`)
        .set('Authorization', `Bearer ${pharmacistToken}`)
        .set(csrf)
        .send({ email: 'new@example.com' })
        .expect(403);

      await request(app.getHttpServer())
        .get(`/api/v1/audit-logs/pharmacy/${p1Id}`)
        .set('Authorization', `Bearer ${pharmacistToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .get(`/api/v1/audit-logs/pharmacy/${p1Id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);
    });
  });

  describe('SEC-05: Pagination boundary checks', () => {
    it('handles limit=0, -1, 101, 100000, abc without 500 and caps at <= 100', async () => {
      const adminToken = tokenFor(UserRole.ADMIN, adminUserId);
      for (const limit of ['0', '-1', 'abc']) {
        const res = await request(app.getHttpServer())
          .get(`/api/v1/audit-logs?limit=${limit}`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect([200, 400]).toContain(res.status);
      }
      for (const limit of ['101', '100000']) {
        const res = await request(app.getHttpServer())
          .get(`/api/v1/audit-logs?limit=${limit}`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect(res.status).toBe(200);
        expect(res.body?.data?.meta?.limit).toBeLessThanOrEqual(100);
        expect(res.body?.data?.meta?.limit).toBeGreaterThanOrEqual(1);
      }
    });
  });

  describe('SEC-06: CSRF and token expiry/invalidity', () => {
    it('rejects mutating requests without CSRF header and rejects invalid bearer token', async () => {
      const ownerAToken = tokenFor(UserRole.PHARMACY_OWNER, ownerAId);

      await request(app.getHttpServer())
        .patch(`/api/v1/pharmacies/${p1Id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ phone: '+250788000001' })
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/users/profile')
        .set('Authorization', 'Bearer invalid.jwt.token')
        .expect(401);
    });
  });

  describe('SMS-T04: Forged webhook rejection', () => {
    it('rejects delivery-status webhook without valid secret', async () => {
      const resNoSecret = await request(app.getHttpServer())
        .post('/api/v1/reminders/webhooks/delivery-status')
        .send({ id: 'msg-1', status: 'Delivered' });
      expect([401, 403]).toContain(resNoSecret.status);

      const resWrongSecret = await request(app.getHttpServer())
        .post('/api/v1/reminders/webhooks/delivery-status')
        .set('x-sms-webhook-secret', 'wrong-secret')
        .send({ id: 'msg-1', status: 'Delivered' });
      expect([401, 403]).toContain(resWrongSecret.status);

      const resValidSecret = await request(app.getHttpServer())
        .post('/api/v1/reminders/webhooks/delivery-status')
        .set('x-sms-webhook-secret', 'test-webhook-secret-12345')
        .send({ id: 'msg-1', status: 'Delivered' });
      expect(resValidSecret.status).toBe(200);
    });
  });

  describe('INS-T01: Cross-insurer isolation', () => {
    it('blocks Insurer B from reading or modifying Insurer A resources', async () => {
      const insurerBToken = tokenFor(UserRole.INSURANCE, insurerBUserId);
      const csrf = await getCsrfHeaders();

      const summaryRes = await request(app.getHttpServer())
        .get(`/api/v1/insurance/summary?insuranceId=${insurerAId}`)
        .set('Authorization', `Bearer ${insurerBToken}`);
      expect(summaryRes.status).toBe(403);

      const claimsRes = await request(app.getHttpServer())
        .get(`/api/v1/insurance/claims?insuranceId=${insurerAId}`)
        .set('Authorization', `Bearer ${insurerBToken}`);
      expect(claimsRes.status).toBe(403);

      const claimByIdRes = await request(app.getHttpServer())
        .get(`/api/v1/insurance/claims/${claimAId}`)
        .set('Authorization', `Bearer ${insurerBToken}`);
      expect(claimByIdRes.status).toBe(403);

      const patchClaimRes = await request(app.getHttpServer())
        .patch(`/api/v1/insurance/claims/${claimAId}/status`)
        .set('Authorization', `Bearer ${insurerBToken}`)
        .set(csrf)
        .send({ status: 'APPROVED' });
      expect(patchClaimRes.status).toBe(403);

      const patByIdRes = await request(app.getHttpServer())
        .get(`/api/v1/insurance/patients/${insuredPatAId}`)
        .set('Authorization', `Bearer ${insurerBToken}`);
      expect(patByIdRes.status).toBe(403);

      const reportRes = await request(app.getHttpServer())
        .get(`/api/v1/insurance/reports/monthly-summary?insuranceId=${insurerAId}`)
        .set('Authorization', `Bearer ${insurerBToken}`);
      expect(reportRes.status).toBe(403);
    });
  });
});
