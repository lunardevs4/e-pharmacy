import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import {
  validateSafeString,
  validateUuid,
  validatePositiveInt,
  validateGeoCoordinate,
} from '../common/security/security.util';
import { ApiCacheService } from '../common/cache/api-cache.service';

@Injectable()
export class SearchService {
  constructor(
    private prismaService: PrismaService,
    private apiCache: ApiCacheService,
  ) {}

  async searchMedicines(
    query?: string,
    categoryId?: string,
    latitude?: number,
    longitude?: number,
    radius: number = 5,
    page: number = 1,
    limit: number = 10,
    insuranceId?: string,
  ) {
    const cacheKey = `search:medicines:${JSON.stringify({
      query: query?.trim() ?? '',
      categoryId: categoryId ?? '',
      latitude: latitude ?? null,
      longitude: longitude ?? null,
      radius,
      page,
      limit,
      insuranceId: insuranceId ?? '',
    })}`;

    return this.apiCache.getOrSet(
      cacheKey,
      () => this.executeSearchMedicines(
        query,
        categoryId,
        latitude,
        longitude,
        radius,
        page,
        limit,
        insuranceId,
      ),
      15_000,
    );
  }

  private async executeSearchMedicines(
    query?: string,
    categoryId?: string,
    latitude?: number,
    longitude?: number,
    radius: number = 5,
    page: number = 1,
    limit: number = 10,
    insuranceId?: string,
  ) {
    const prisma = this.prismaService.prisma;
    const safePage = validatePositiveInt(page, 'page', 1);
    const safeLimit = validatePositiveInt(limit, 'limit', 10);
    const safeRadius = validatePositiveInt(radius, 'radius', 5);
    const trimmedQuery = query?.trim();
    const safeQuery = trimmedQuery
      ? validateSafeString(trimmedQuery, 'query', 200)
      : undefined;
    const safeCategoryId = categoryId
      ? validateUuid(categoryId, 'categoryId')
      : undefined;
    const safeLat = validateGeoCoordinate(latitude, 'latitude', [-90, 90]);
    const safeLon = validateGeoCoordinate(longitude, 'longitude', [-180, 180]);

    const where: any = {
      medicine: {
        is: {},
      },
      deletedAt: null,
      quantity: { gt: 0 },
      OR: [{ expiryDate: null }, { expiryDate: { gt: new Date() } }],
      pharmacy: { isActive: true, status: 'APPROVED', deletedAt: null },
    };

    if (safeQuery) {
      where.medicine.is.OR = [
        { tradeName: { contains: safeQuery, mode: 'insensitive' } },
        { genericName: { contains: safeQuery, mode: 'insensitive' } },
      ];
    }

    if (safeCategoryId) {
      where.medicine.is.categoryId = safeCategoryId;
    }

    const inventories = await prisma.inventory.findMany({
      where,
      include: {
        medicine: { include: { category: true, manufacturer: true } },
        pharmacy: {
          select: {
            id: true,
            name: true,
            address: true,
            phone: true,
            latitude: true,
            longitude: true,
          },
        },
      },
    });

    const agreementsByPharmacy = new Map<string, any>();
    const tariffsByMedicine = new Map<string, any>();
    if (insuranceId && inventories.length > 0) {
      const pharmacyIds = [...new Set(inventories.map((item) => item.pharmacyId))];
      const medicineIds = [...new Set(inventories.map((item) => item.medicineId))];
      const [agreements, tariffs] = await Promise.all([
        prisma.pharmacyInsuranceAgreement.findMany({
          where: { insuranceId, pharmacyId: { in: pharmacyIds } },
          include: {
            insurance: {
              select: {
                id: true,
                name: true,
                code: true,
                defaultCoveragePercentage: true,
              },
            },
          },
        }),
        prisma.insuranceMedicineTariff.findMany({
          where: { insuranceId, medicineId: { in: medicineIds } },
        }),
      ]);
      agreements.forEach((agreement) => agreementsByPharmacy.set(agreement.pharmacyId, agreement));
      tariffs.forEach((tariff) => tariffsByMedicine.set(tariff.medicineId, tariff));
    }

    const results = await Promise.all(
      inventories.map((inv) => {
        const baseResult = {
          medicine: inv.medicine,
          pharmacy: inv.pharmacy,
          price: inv.price,
          quantity: inv.quantity,
          expiryDate: inv.expiryDate,
          distance:
            safeLat !== undefined &&
            safeLon !== undefined &&
            inv.pharmacy.latitude &&
            inv.pharmacy.longitude
              ? this.calculateDistance(
                  safeLat,
                  safeLon,
                  parseFloat(inv.pharmacy.latitude.toString()),
                  parseFloat(inv.pharmacy.longitude.toString()),
                )
              : null,
        };

        if (insuranceId) {
          const insuranceCoverage = this.calculateInsuranceCoverage(
            Number(inv.price),
            agreementsByPharmacy.get(inv.pharmacyId),
            tariffsByMedicine.get(inv.medicineId),
          );
          return { ...baseResult, insuranceCoverage };
        }

        return baseResult;
      }),
    );

    const hasLocation = safeLat !== undefined && safeLon !== undefined;
    const nearbyResults = hasLocation
      ? results.filter(
          (result) => result.distance !== null && result.distance <= safeRadius,
        )
      : results;
    const usedFallback =
      hasLocation && nearbyResults.length === 0 && results.length > 0;
    const selectedResults = usedFallback ? results : nearbyResults;

    selectedResults.sort((a, b) => {
      const relevanceDifference =
        this.getMedicineMatchRank(b.medicine, safeQuery) -
        this.getMedicineMatchRank(a.medicine, safeQuery);

      if (relevanceDifference !== 0) {
        return relevanceDifference;
      }

      if (a.distance === null) return 1;
      if (b.distance === null) return -1;
      return a.distance - b.distance;
    });

    const skip = (safePage - 1) * safeLimit;

    return {
      data: selectedResults.slice(skip, skip + safeLimit),
      meta: {
        page: safePage,
        limit: safeLimit,
        radius: safeRadius,
        total: selectedResults.length,
        usedFallback,
      },
    };
  }

  private calculateDistance(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371;
    const dLat = this.toRad(lat2 - lat1);
    const dLon = this.toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRad(lat1)) *
        Math.cos(this.toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private getMedicineMatchRank(medicine: any, query?: string): number {
    if (!query) return 0;

    const normalizedQuery = query.trim().toLowerCase();
    const tradeName = String(medicine.tradeName ?? '').toLowerCase();
    const genericName = String(medicine.genericName ?? '').toLowerCase();

    if (tradeName === normalizedQuery) return 4;
    if (genericName === normalizedQuery) return 3;
    if (tradeName.startsWith(normalizedQuery)) return 2;
    if (genericName.startsWith(normalizedQuery)) return 1;
    return 0;
  }

  private toRad(Value: number): number {
    return (Value * Math.PI) / 180;
  }

  private calculateInsuranceCoverage(
    retailPrice: number,
    agreement: any,
    tariff: any,
  ) {
    if (!agreement || agreement.status !== 'ACTIVE') {
      return {
        isCovered: false,
        hasAgreement: false,
        insurancePays: 0,
        patientPays: retailPrice,
        message: 'No active agreement between pharmacy and insurance',
      };
    }

    if (!tariff || !tariff.isCovered || tariff.status !== 'ACTIVE') {
      return {
        isCovered: false,
        hasAgreement: true,
        insurancePays: 0,
        patientPays: retailPrice,
        message: 'Medicine not covered by insurance tariff',
        insuranceName: agreement.insurance.name,
        insuranceCode: agreement.insurance.code,
      };
    }

    const coveragePercentage = agreement.customCoverageRate
      ? Number(agreement.customCoverageRate)
      : Number(tariff.coveragePercentage);

    let insurancePays: number;
    let patientPays: number;

    if (tariff.fixedCopayAmount) {
      insurancePays = Math.max(
        0,
        retailPrice - Number(tariff.fixedCopayAmount),
      );
      patientPays = Number(tariff.fixedCopayAmount);
    } else {
      insurancePays = retailPrice * (coveragePercentage / 100);
      patientPays = retailPrice - insurancePays;
    }

    return {
      isCovered: true,
      hasAgreement: true,
      insurancePays: Math.round(insurancePays * 100) / 100,
      patientPays: Math.round(patientPays * 100) / 100,
      coveragePercentage,
      copayPercentage: 100 - coveragePercentage,
      requiresPreAuth: tariff.requiresPreAuth,
      coveredPrice: Number(tariff.coveredPrice),
      insuranceName: agreement.insurance.name,
      insuranceCode: agreement.insurance.code,
      insuranceId: agreement.insurance.id,
    };
  }
}
