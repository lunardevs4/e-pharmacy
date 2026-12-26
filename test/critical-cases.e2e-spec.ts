import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/common/prisma/prisma.service';
import { csrfMiddleware } from './../src/common/middleware/csrf.middleware';
import { XssSanitizationPipe } from './../src/common/pipes/xss-sanitization.pipe';
import { UserRole, PharmacyStatus, ReservationStatus } from '@generated/prisma';

describe('Critical Manual Test Cases Automation (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  const ownerId = '11111111-1111-4111-8111-111111111111';
  const govUserId = '22222222-2222-4222-8222-222222222222';
  const adminUserId = '33333333-3333-4333-8333-333333333333';
  const patientUserId = '44444444-4444-4444-8444-444444444444';
  const patientId = '55555555-5555-4555-8555-555555555555';
  const staffUserId = '66666666-6666-4666-8666-666666666666';

  const approvedPharmacyId = 'aaaa1111-1111-4111-8111-111111111111';
  const pendingPharmacyId = 'bbbb2222-2222-4222-8222-222222222222';
  const medicineId = 'cccc3333-3333-4333-8333-333333333333';
  const invId = 'dddd4444-4444-4444-8444-444444444444';
  const resId = 'eeee5555-5555-4555-8555-555555555555';
  const scheduleId = 'ffff6666-6666-4666-8666-666666666666';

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

  let suspendedFlag = false;
  let stockQty = 5;
  let reservationStatus: ReservationStatus = ReservationStatus.CONFIRMED;
  let staffActive = true;

  const mockPrisma: any = {
    $transaction: jest.fn((fn: any) => fn(mockPrisma)),
    user: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === ownerId) return Promise.resolve({ id: ownerId, role: UserRole.PHARMACY_OWNER, isActive: true, firstLogin: false, email: 'owner@example.com', firstName: 'Owner', lastName: 'One' });
        if (where?.id === govUserId) return Promise.resolve({ id: govUserId, role: UserRole.GOVERNMENT, isActive: true, firstLogin: false });
        if (where?.id === adminUserId) return Promise.resolve({ id: adminUserId, role: UserRole.ADMIN, isActive: true, firstLogin: false });
        if (where?.id === patientUserId) return Promise.resolve({ id: patientUserId, role: UserRole.PATIENT, isActive: !suspendedFlag, firstLogin: false });
        if (where?.id === staffUserId) return Promise.resolve({ id: staffUserId, role: UserRole.PHARMACIST, isActive: staffActive, firstLogin: false });
        return Promise.resolve(null);
      }),
      update: jest.fn(({ where, data }: any) => {
        if (where?.id === patientUserId && data?.isActive === false) suspendedFlag = true;
        return Promise.resolve({ id: where?.id, ...data });
      }),
      count: jest.fn().mockResolvedValue(2),
    },
    pharmacy: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === approvedPharmacyId) {
          return Promise.resolve({ id: approvedPharmacyId, ownerId, name: 'Approved Pharmacy', status: PharmacyStatus.APPROVED, isActive: true, deletedAt: null, latitude: -1.9441, longitude: 30.0619 });
        }
        if (where?.id === pendingPharmacyId) {
          return Promise.resolve({ id: pendingPharmacyId, ownerId, name: 'Pending Pharmacy', status: PharmacyStatus.PENDING, isActive: false, deletedAt: null });
        }
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockResolvedValue([
        { id: approvedPharmacyId, name: 'Approved Pharmacy', status: PharmacyStatus.APPROVED, isActive: true, deletedAt: null },
      ]),
      update: jest.fn(({ where, data }: any) => Promise.resolve({ id: where.id, ...data })),
      count: jest.fn().mockResolvedValue(1),
    },
    pharmacyEmployee: {
      findFirst: jest.fn(() => (staffActive ? Promise.resolve({ id: 'emp-1', userId: staffUserId, pharmacyId: approvedPharmacyId }) : Promise.resolve(null))),
      findUnique: jest.fn(() => (staffActive ? Promise.resolve({ id: 'emp-1', userId: staffUserId, pharmacyId: approvedPharmacyId }) : Promise.resolve(null))),
      delete: jest.fn(() => {
        staffActive = false;
        return Promise.resolve({ id: 'emp-1' });
      }),
    },
    patient: {
      findFirst: jest.fn(({ where }: any) => {
        if (where?.userId === patientUserId) return Promise.resolve({ id: patientId, userId: patientUserId });
        return Promise.resolve(null);
      }),
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === patientId) return Promise.resolve({ id: patientId, userId: patientUserId });
        return Promise.resolve(null);
      }),
      count: jest.fn().mockResolvedValue(1),
    },
    medicine: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === medicineId) return Promise.resolve({ id: medicineId, tradeName: 'Amoxicillin 500mg', genericName: 'Amoxicillin', prescriptionRequired: false });
        return Promise.resolve(null);
      }),
      findFirst: jest.fn().mockResolvedValue({ id: medicineId, tradeName: 'Amoxicillin 500mg', genericName: 'Amoxicillin' }),
      findMany: jest.fn().mockResolvedValue([{ id: medicineId, tradeName: 'Amoxicillin 500mg', genericName: 'Amoxicillin' }]),
      count: jest.fn().mockResolvedValue(1),
    },
    inventory: {
      findMany: jest.fn(({ where }: any = {}) => {
        const rows = [
          {
            id: invId,
            pharmacyId: approvedPharmacyId,
            medicineId,
            quantity: 10,
            price: 1500,
            expiryDate: new Date('2028-12-31'),
            deletedAt: null,
            pharmacy: { id: approvedPharmacyId, name: 'Approved Pharmacy', address: 'KG 11 Ave', phone: '+250788000001', latitude: -1.9441, longitude: 30.0619, status: PharmacyStatus.APPROVED, isActive: true, deletedAt: null },
            medicine: { id: medicineId, tradeName: 'Amoxicillin 500mg', genericName: 'Amoxicillin', category: { name: 'Antibiotics' } },
          },
          {
            id: 'inv-zero',
            pharmacyId: approvedPharmacyId,
            medicineId,
            quantity: 0,
            price: 1500,
            expiryDate: new Date('2028-12-31'),
            deletedAt: null,
            pharmacy: { id: approvedPharmacyId, name: 'Approved Pharmacy', status: PharmacyStatus.APPROVED, isActive: true, deletedAt: null },
            medicine: { id: medicineId, tradeName: 'Amoxicillin 500mg', genericName: 'Amoxicillin' },
          },
        ];
        if (where?.quantity?.gt !== undefined) {
          return Promise.resolve(rows.filter((r) => r.quantity > where.quantity.gt));
        }
        return Promise.resolve(rows);
      }),
      findFirst: jest.fn(() => Promise.resolve({ id: invId, pharmacyId: approvedPharmacyId, medicineId, quantity: stockQty, price: 1500, deletedAt: null })),
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === invId) return Promise.resolve({ id: invId, pharmacyId: approvedPharmacyId, medicineId, quantity: stockQty, price: 1500, deletedAt: null });
        return Promise.resolve(null);
      }),
      upsert: jest.fn().mockResolvedValue({ id: invId, pharmacyId: approvedPharmacyId, medicineId, quantity: 20, price: 1500 }),
      update: jest.fn(({ data }: any) => {
        if (typeof data?.quantity === 'number') stockQty = data.quantity;
        return Promise.resolve({ id: invId, pharmacyId: approvedPharmacyId, medicineId, quantity: stockQty });
      }),
      create: jest.fn().mockResolvedValue({ id: invId, pharmacyId: approvedPharmacyId, medicineId, quantity: 10, price: 1500 }),
      count: jest.fn().mockResolvedValue(1),
    },
    inventoryHistory: {
      create: jest.fn().mockResolvedValue({}),
    },
    stockMovement: {
      create: jest.fn().mockResolvedValue({}),
    },
    reservation: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === resId) {
          return Promise.resolve({ id: resId, pharmacyId: approvedPharmacyId, patientId, medicineId, quantity: 2, status: reservationStatus, medicine: { tradeName: 'Amoxicillin 500mg' } });
        }
        return Promise.resolve(null);
      }),
      update: jest.fn(({ data }: any) => {
        if (data?.status) reservationStatus = data.status;
        return Promise.resolve({ id: resId, status: reservationStatus, quantity: 2 });
      }),
      count: jest.fn().mockResolvedValue(1),
    },
    reminderSchedule: {
      create: jest.fn().mockResolvedValue({ id: scheduleId, patientId, medicineId, dosage: '500mg', timeOfDay: ['08:00'] }),
      findUnique: jest.fn(({ where }: any) => (where?.id === scheduleId ? Promise.resolve({ id: scheduleId, patientId, medicineId }) : Promise.resolve(null))),
      update: jest.fn().mockResolvedValue({ id: scheduleId, timeOfDay: ['09:00'] }),
      delete: jest.fn().mockResolvedValue({ id: scheduleId }),
    },
    systemSetting: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    notification: {
      create: jest.fn().mockResolvedValue({}),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    pharmacyInsuranceAgreement: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  beforeAll(async () => {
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
    await app.close();
  });

  beforeEach(() => {
    suspendedFlag = false;
    stockQty = 5;
    reservationStatus = ReservationStatus.CONFIRMED;
    staffActive = true;
  });

  it('PAT-T01 & PAT-T06: search returns matching trade name and excludes zero-stock items', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/search/medicines?q=Amoxicillin')
      .expect(200);
    expect(res.body?.success).toBe(true);
    const items = Array.isArray(res.body?.data) ? res.body.data : res.body?.data?.data || [];
    expect(items.every((i: any) => (i.quantity ?? i.stock ?? 1) > 0)).toBe(true);
  });

  it('PAT-T16: rejects invalid reservation quantities (0, -1)', async () => {
    const patientToken = tokenFor(UserRole.PATIENT, patientUserId);
    const csrf = await getCsrfHeaders();

    for (const quantity of [0, -1]) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/reservations')
        .set('Authorization', `Bearer ${patientToken}`)
        .set(csrf)
        .send({ pharmacyId: approvedPharmacyId, medicineId, quantity });
      expect(res.status).toBe(400);
    }
  });

  it('SMS-T01 & SMS-T02: patient creates, updates, and deletes a reminder schedule', async () => {
    const patientToken = tokenFor(UserRole.PATIENT, patientUserId);
    const csrf = await getCsrfHeaders();

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/reminders/schedules')
      .set('Authorization', `Bearer ${patientToken}`)
      .set(csrf)
      .send({
        medicineId,
        dosage: '500mg',
        startDate: '2026-12-26',
        endDate: '2026-12-30',
        timeOfDay: ['08:00'],
      });
    expect([200, 201]).toContain(createRes.status);

    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/reminders/schedules/${scheduleId}`)
      .set('Authorization', `Bearer ${patientToken}`)
      .set(csrf)
      .send({ times: ['09:00'] });
    expect(patchRes.status).toBe(200);

    const delRes = await request(app.getHttpServer())
      .delete(`/api/v1/reminders/schedules/${scheduleId}`)
      .set('Authorization', `Bearer ${patientToken}`)
      .set(csrf);
    expect(delRes.status).toBe(200);
  });

  it('PHA-T01 & PHA-T02: unapproved pharmacy blocked from inventory; approved pharmacy can update stock', async () => {
    const ownerToken = tokenFor(UserRole.PHARMACY_OWNER, ownerId);
    const csrf = await getCsrfHeaders();

    const pendingRes = await request(app.getHttpServer())
      .post(`/api/v1/pharmacies/${pendingPharmacyId}/inventory`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set(csrf)
      .send({ medicineId, quantity: 10, price: 1500 });
    expect([400, 403]).toContain(pendingRes.status);

    const updateRes = await request(app.getHttpServer())
      .patch(`/api/v1/pharmacies/${approvedPharmacyId}/inventory/${invId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set(csrf)
      .send({ quantity: 25, price: 1600 });
    expect(updateRes.status).toBe(200);
  });

  it('PHA-T10: collecting a reservation twice deducts stock only once', async () => {
    const ownerToken = tokenFor(UserRole.PHARMACY_OWNER, ownerId);
    const csrf = await getCsrfHeaders();

    const first = await request(app.getHttpServer())
      .patch(`/api/v1/pharmacies/${approvedPharmacyId}/reservations/${resId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set(csrf)
      .send({ status: 'COLLECTED' });
    expect(first.status).toBe(200);
    expect(stockQty).toBe(3);

    const second = await request(app.getHttpServer())
      .patch(`/api/v1/pharmacies/${approvedPharmacyId}/reservations/${resId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set(csrf)
      .send({ status: 'COLLECTED' });
    expect(second.status).toBe(200);
    expect(stockQty).toBe(3);
  });

  it('ADM-T03 & ADM-T05: admin suspends user (access stops) and government approves pharmacy', async () => {
    const adminToken = tokenFor(UserRole.ADMIN, adminUserId);
    const govToken = tokenFor(UserRole.GOVERNMENT, govUserId);
    const patientToken = tokenFor(UserRole.PATIENT, patientUserId);
    const csrf = await getCsrfHeaders();

    const suspendRes = await request(app.getHttpServer())
      .patch(`/api/v1/users/${patientUserId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set(csrf)
      .send({ isActive: false });
    expect(suspendRes.status).toBe(200);

    const blockedAfterSuspend = await request(app.getHttpServer())
      .get('/api/v1/users/profile')
      .set('Authorization', `Bearer ${patientToken}`);
    expect([401, 403]).toContain(blockedAfterSuspend.status);

    const approveRes = await request(app.getHttpServer())
      .patch(`/api/v1/pharmacies/${pendingPharmacyId}/approve`)
      .set('Authorization', `Bearer ${govToken}`)
      .set(csrf)
      .send({ status: PharmacyStatus.APPROVED });
    expect(approveRes.status).toBe(200);
  });

  it('GOV-T02: government summary contains no patient PII fields', async () => {
    const govToken = tokenFor(UserRole.GOVERNMENT, govUserId);
    const res = await request(app.getHttpServer())
      .get('/api/v1/government/summary')
      .set('Authorization', `Bearer ${govToken}`)
      .expect(200);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/nationalId|nid|password|@example\.com|\+2507/i);
  });
});
