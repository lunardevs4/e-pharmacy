import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { existsSync } from 'fs';
import { basename, join } from 'path';
import { UserRole } from '@generated/prisma';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PrismaService } from '../common/prisma/prisma.service';

@ApiTags('Uploads')
@Controller('uploads')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class UploadsAccessController {
  constructor(private readonly prismaService: PrismaService) {}

  private sanitizeFilename(filename: string): string {
    const clean = basename(filename || '');
    if (
      !clean ||
      clean !== filename ||
      clean.includes('..') ||
      clean.includes('/') ||
      clean.includes('\\')
    ) {
      throw new BadRequestException('Invalid filename');
    }
    return clean;
  }

  private async isAuthorizedPharmacyStaff(
    user: { id: string; role: string },
    pharmacyId: string | null | undefined,
    ownerId: string | null | undefined,
  ): Promise<boolean> {
    if (!pharmacyId) return false;
    if (
      (user.role === UserRole.PHARMACY_OWNER ||
        user.role === UserRole.PHARMACY) &&
      ownerId === user.id
    ) {
      return true;
    }
    if (user.role === UserRole.PHARMACIST) {
      const employee = await this.prismaService.prisma.pharmacyEmployee.findUnique({
        where: {
          pharmacyId_userId: {
            pharmacyId,
            userId: user.id,
          },
        },
      });
      return Boolean(employee);
    }
    return false;
  }

  private sendProtectedFile(
    res: Response,
    folder: 'prescriptions' | 'licenses',
    filename: string,
  ) {
    const fullPath = join(process.cwd(), 'uploads', folder, filename);
    if (!existsSync(fullPath)) {
      throw new NotFoundException('Uploaded file not found');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self'; style-src 'self'",
    );
    res.setHeader('Cache-Control', 'private, no-store');
    return res.sendFile(fullPath);
  }

  @Get('prescriptions/:filename')
  @ApiOperation({ summary: 'Download a prescription file (authorized users only)' })
  async getPrescriptionFile(
    @Param('filename') filename: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const safeName = this.sanitizeFilename(filename);
    const documentUrl = `/uploads/prescriptions/${safeName}`;
    const user = req.user;

    const prescription = await this.prismaService.prisma.prescription.findFirst({
      where: { documentUrl },
      select: {
        id: true,
        pharmacyId: true,
        patient: { select: { userId: true } },
        pharmacy: { select: { ownerId: true } },
      },
    });

    if (!prescription) {
      throw new ForbiddenException('You are not authorized to access this file');
    }

    const isOwningPatient =
      user.role === UserRole.PATIENT &&
      prescription.patient?.userId === user.id;
    const isPharmacyStaff = await this.isAuthorizedPharmacyStaff(
      user,
      prescription.pharmacyId,
      prescription.pharmacy?.ownerId,
    );

    if (!isOwningPatient && !isPharmacyStaff) {
      throw new ForbiddenException('You are not authorized to access this file');
    }

    return this.sendProtectedFile(res, 'prescriptions', safeName);
  }

  @Get('licenses/:filename')
  @ApiOperation({ summary: 'Download a pharmacy license file (authorized users only)' })
  async getLicenseFile(
    @Param('filename') filename: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const safeName = this.sanitizeFilename(filename);
    const licenseUrl = `/uploads/licenses/${safeName}`;
    const user = req.user;

    if (user.role === UserRole.ADMIN || user.role === UserRole.GOVERNMENT) {
      return this.sendProtectedFile(res, 'licenses', safeName);
    }

    const pharmacy = await this.prismaService.prisma.pharmacy.findFirst({
      where: { licenseUrl, deletedAt: null },
      select: { id: true, ownerId: true },
    });

    if (!pharmacy) {
      throw new ForbiddenException('You are not authorized to access this file');
    }

    const isAuthorized = await this.isAuthorizedPharmacyStaff(
      user,
      pharmacy.id,
      pharmacy.ownerId,
    );
    if (!isAuthorized) {
      throw new ForbiddenException('You are not authorized to access this file');
    }

    return this.sendProtectedFile(res, 'licenses', safeName);
  }
}
