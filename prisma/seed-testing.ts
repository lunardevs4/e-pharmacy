import * as bcrypt from 'bcrypt';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, PharmacyStatus, UserRole } from '../src/generated/prisma';

const connectionString = process.env.DATABASE_URL?.trim();
if (!connectionString || connectionString.includes('neon.tech')) {
  console.error('Refusing to seed: DATABASE_URL must point to a local/CI test PostgreSQL database.');
  process.exit(1);
}

const pool = new Pool({ connectionString });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function main() {
  const passwordHash = await bcrypt.hash('TestPass123!', 10);

  const users = [
    { email: 'patient@test.rw', phone: '+250788000001', firstName: 'Aline', lastName: 'Uwimana', role: UserRole.PATIENT },
    { email: 'patient2@test.rw', phone: '+250788000002', firstName: 'Eric', lastName: 'Nshimiyimana', role: UserRole.PATIENT },
    { email: 'owner1@test.rw', phone: '+250788000003', firstName: 'Jean', lastName: 'Habimana', role: UserRole.PHARMACY_OWNER },
    { email: 'owner2@test.rw', phone: '+250788000004', firstName: 'Marie', lastName: 'Mukamana', role: UserRole.PHARMACY_OWNER },
    { email: 'pharmacist1@test.rw', phone: '+250788000005', firstName: 'Paul', lastName: 'Kagabo', role: UserRole.PHARMACIST },
    { email: 'insurer1@test.rw', phone: '+250788000006', firstName: 'Grace', lastName: 'Iradukunda', role: UserRole.INSURANCE },
    { email: 'insurer2@test.rw', phone: '+250788000007', firstName: 'David', lastName: 'Mugisha', role: UserRole.INSURANCE },
    { email: 'gov@test.rw', phone: '+250788000008', firstName: 'Claire', lastName: 'Ingabire', role: UserRole.GOVERNMENT },
    { email: 'admin@test.rw', phone: '+250788000009', firstName: 'System', lastName: 'Admin', role: UserRole.ADMIN },
  ];

  const createdUsers: Record<string, any> = {};
  for (const u of users) {
    createdUsers[u.email] = await prisma.user.upsert({
      where: { email: u.email },
      update: { isActive: true, emailVerified: true },
      create: { ...u, password: passwordHash, isActive: true, emailVerified: true, firstLogin: false },
    });
  }

  for (const email of ['patient@test.rw', 'patient2@test.rw']) {
    const user = createdUsers[email];
    await prisma.patient.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id, district: 'Gasabo', province: 'Kigali' },
    });
  }

  const p1 = await prisma.pharmacy.create({
    data: {
      ownerId: createdUsers['owner1@test.rw'].id,
      name: 'Kigali Central Test Pharmacy',
      address: 'KG 11 Ave, Kigali',
      latitude: -1.9441,
      longitude: 30.0619,
      phone: '+250788100001',
      district: 'Gasabo',
      province: 'Kigali',
      status: PharmacyStatus.APPROVED,
      isActive: true,
    },
  });

  const p2 = await prisma.pharmacy.create({
    data: {
      ownerId: createdUsers['owner2@test.rw'].id,
      name: 'Nyarugenge Test Pharmacy',
      address: 'KN 5 Rd, Kigali',
      latitude: -1.9536,
      longitude: 30.0606,
      phone: '+250788100002',
      district: 'Nyarugenge',
      province: 'Kigali',
      status: PharmacyStatus.APPROVED,
      isActive: true,
    },
  });

  await prisma.pharmacy.create({
    data: {
      ownerId: createdUsers['owner1@test.rw'].id,
      name: 'Pending Test Pharmacy',
      address: 'KK 15 Ave, Kigali',
      phone: '+250788100003',
      district: 'Kicukiro',
      province: 'Kigali',
      status: PharmacyStatus.PENDING,
      isActive: false,
    },
  });

  await prisma.pharmacyEmployee.create({
    data: {
      pharmacyId: p1.id,
      userId: createdUsers['pharmacist1@test.rw'].id,
      role: 'PHARMACIST',
    },
  });

  const cat = await prisma.category.upsert({
    where: { name: 'Antibiotics' },
    update: {},
    create: { name: 'Antibiotics' },
  });

  const medNames = [
    ['Amoxicillin 500mg', 'Amoxicillin'],
    ['Paracetamol 500mg', 'Paracetamol'],
    ['Metformin 850mg', 'Metformin'],
    ['Ibuprofen 400mg', 'Ibuprofen'],
    ['Ciprofloxacin 500mg', 'Ciprofloxacin'],
    ['Azithromycin 250mg', 'Azithromycin'],
    ['Omeprazole 20mg', 'Omeprazole'],
    ['Amlodipine 5mg', 'Amlodipine'],
    ['Losartan 50mg', 'Losartan'],
    ['Cetirizine 10mg', 'Cetirizine'],
    ['Atorvastatin 20mg', 'Atorvastatin'],
    ['Doxycycline 100mg', 'Doxycycline'],
    ['Coartem 20/120mg', 'Artemether/Lumefantrine'],
    ['Salbutamol 100mcg', 'Salbutamol'],
    ['Amoxicillin/Clavulanate 625mg', 'Amoxicillin/Clavulanic Acid'],
    ['Insulin Glargine 100IU', 'Insulin Glargine'],
    ['Captopril 25mg', 'Captopril'],
    ['Furosemide 40mg', 'Furosemide'],
    ['Fluconazole 150mg', 'Fluconazole'],
    ['Metronidazole 400mg', 'Metronidazole'],
    ['Prednisolone 5mg', 'Prednisolone'],
    ['Loratadine 10mg', 'Loratadine'],
    ['Ranitidine 150mg', 'Ranitidine'],
    ['Diclofenac 50mg', 'Diclofenac'],
    ['Aspirin 100mg', 'Acetylsalicylic Acid'],
    ['Zinc Sulfate 20mg', 'Zinc Sulfate'],
    ['ORS Sachet', 'Oral Rehydration Salts'],
    ['Albendazole 400mg', 'Albendazole'],
    ['Enalapril 10mg', 'Enalapril'],
    ['Glibenclamide 5mg', 'Glibenclamide'],
  ];

  const createdMeds = [];
  for (const [tradeName, genericName] of medNames) {
    createdMeds.push(
      await prisma.medicine.create({
        data: { tradeName, genericName, categoryId: cat.id },
      }),
    );
  }

  // Available stock at P1, zero stock at P2 for med[1], expired stock at P2 for med[2]
  await prisma.inventory.create({
    data: {
      pharmacyId: p1.id,
      medicineId: createdMeds[0].id,
      quantity: 25,
      price: 1500,
      expiryDate: new Date('2028-12-31'),
    },
  });
  await prisma.inventory.create({
    data: {
      pharmacyId: p2.id,
      medicineId: createdMeds[1].id,
      quantity: 0,
      price: 500,
      expiryDate: new Date('2028-12-31'),
    },
  });
  await prisma.inventory.create({
    data: {
      pharmacyId: p2.id,
      medicineId: createdMeds[2].id,
      quantity: 10,
      price: 2000,
      expiryDate: new Date('2024-01-01'),
    },
  });

  await prisma.insuranceProvider.upsert({
    where: { code: 'TESTINS1' },
    update: {},
    create: {
      userId: createdUsers['insurer1@test.rw'].id,
      name: 'Test Insurer One',
      code: 'TESTINS1',
    },
  });
  await prisma.insuranceProvider.upsert({
    where: { code: 'TESTINS2' },
    update: {},
    create: {
      userId: createdUsers['insurer2@test.rw'].id,
      name: 'Test Insurer Two',
      code: 'TESTINS2',
    },
  });

  console.log('Seeded synthetic test data: 9 users, 3 pharmacies, 30 medicines, 2 insurers.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
