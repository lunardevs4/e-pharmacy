import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  Req,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiQuery,
  ApiParam,
  ApiBearerAuth,
  ApiBody,
} from '@nestjs/swagger';
import { InsuranceDashboardService } from './insurance-dashboard.service';
import { InsurancePharmaciesService } from './insurance-pharmacies.service';
import { InsuranceTariffsService } from './insurance-tariffs.service';
import { InsuranceClaimsService } from './insurance-claims.service';
import { InsuredPatientsService } from './insured-patients.service';
import { InsuranceCalculationService } from './insurance-calculation.service';
import { InsuranceReportsService } from './insurance-reports.service';
import { Roles } from '../common/guards/roles.decorator';
import { Public } from '../common/guards/public.decorator';
import { UserRole } from '../generated/prisma';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Response } from 'express';
import { Res } from '@nestjs/common';
import {
  CreateInsuranceProviderDto,
  UpdateInsuranceProviderDto,
  CreatePharmacyAgreementDto,
  UpdatePharmacyAgreementDto,
  SetMedicineTariffDto,
  BatchUpdateTariffDto,
  CreateInsuranceClaimDto,
  UpdateClaimStatusDto,
  BatchPayClaimsDto,
  RegisterInsuredPatientDto,
  VerifyPolicyDto,
  InsuranceDashboardQueryDto,
  CalculatePaymentsDto,
  ValidatePatientInsuranceDto,
} from './dto/insurance.dto';

@ApiTags('Insurance')
@Controller('api/v1/insurance')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class InsuranceDashboardController {
  constructor(
    private dashboardService: InsuranceDashboardService,
    private pharmaciesService: InsurancePharmaciesService,
    private tariffsService: InsuranceTariffsService,
    private claimsService: InsuranceClaimsService,
    private patientsService: InsuredPatientsService,
    private calculationService: InsuranceCalculationService,
    private reportsService: InsuranceReportsService,
  ) {}

  @Get('summary')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get insurance dashboard summary' })
  @ApiQuery({ name: 'insuranceId', required: false })
  async getSummary(
    @Req() req: any,
    @Query('insuranceId') insuranceId?: string,
  ) {
    const scopedInsuranceId = await this.dashboardService.resolveInsuranceScope(
      req.user,
      insuranceId,
    );
    return this.dashboardService.getSummary(scopedInsuranceId);
  }

  @Get('claims')
  @Roles(
    UserRole.INSURANCE,
    UserRole.ADMIN,
    UserRole.PHARMACY_OWNER,
    UserRole.PHARMACY,
    UserRole.PHARMACIST,
  )
  @ApiOperation({ summary: 'Get insurance claims with filtering' })
  @ApiQuery({ name: 'insuranceId', required: false })
  @ApiQuery({ name: 'pharmacyId', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getClaims(
    @Req() req: any,
    @Query('insuranceId') insuranceId?: string,
    @Query('pharmacyId') pharmacyId?: string,
    @Query('status') status?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const scopedInsuranceId = await this.dashboardService.resolveInsuranceScope(
      req.user,
      insuranceId,
    );
    const scopedPharmacyId = await this.dashboardService.resolvePharmacyScope(
      req.user,
      pharmacyId,
    );
    return this.claimsService.getClaims(
      scopedInsuranceId,
      scopedPharmacyId,
      status,
      startDate,
      endDate,
      page ? parseInt(page) : 1,
      limit ? parseInt(limit) : 10,
    );
  }

  @Get('claims/outstanding')
  @Roles(
    UserRole.INSURANCE,
    UserRole.ADMIN,
    UserRole.PHARMACY_OWNER,
    UserRole.PHARMACY,
    UserRole.PHARMACIST,
  )
  @ApiOperation({ summary: 'Get outstanding payments' })
  @ApiQuery({ name: 'pharmacyId', required: false })
  async getOutstandingPayments(
    @Req() req: any,
    @Query('pharmacyId') pharmacyId?: string,
  ) {
    const scopedPharmacyId = await this.dashboardService.resolvePharmacyScope(
      req.user,
      pharmacyId,
    );
    return this.claimsService.getOutstandingPayments(scopedPharmacyId);
  }

  @Get('claims/:id')
  @Roles(
    UserRole.INSURANCE,
    UserRole.ADMIN,
    UserRole.PHARMACY_OWNER,
    UserRole.PHARMACY,
    UserRole.PHARMACIST,
  )
  @ApiOperation({ summary: 'Get claim by ID' })
  @ApiParam({ name: 'id', description: 'Claim ID' })
  async getClaimById(@Param('id') id: string, @Req() req: any) {
    const claim = await this.claimsService.getClaimById(id);
    if (req.user.role === UserRole.INSURANCE) {
      const scopedInsuranceId = await this.dashboardService.resolveInsuranceScope(
        req.user,
      );
      this.dashboardService.assertSameInsurance(
        claim.insuranceId,
        scopedInsuranceId,
        'claim',
      );
    } else if (
      req.user.role === UserRole.PHARMACY ||
      req.user.role === UserRole.PHARMACY_OWNER ||
      req.user.role === UserRole.PHARMACIST
    ) {
      await this.dashboardService.resolvePharmacyScope(
        req.user,
        claim.pharmacyId,
      );
    }
    return claim;
  }

  @Post('claims')
  @Roles(
    UserRole.INSURANCE,
    UserRole.ADMIN,
    UserRole.PHARMACY_OWNER,
    UserRole.PHARMACY,
    UserRole.PHARMACIST,
  )
  @ApiOperation({ summary: 'Create new insurance claim' })
  async createClaim(@Req() req: any, @Body() dto: CreateInsuranceClaimDto) {
    const scopedInsuranceId = await this.dashboardService.resolveInsuranceScope(
      req.user,
      dto.insuranceId,
    );
    const scopedPharmacyId = await this.dashboardService.resolvePharmacyScope(
      req.user,
      dto.pharmacyId,
    );
    return this.claimsService.createClaim({
      ...dto,
      ...(scopedInsuranceId ? { insuranceId: scopedInsuranceId } : {}),
      ...(scopedPharmacyId ? { pharmacyId: scopedPharmacyId } : {}),
    });
  }

  @Patch('claims/:id/status')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update claim status' })
  @ApiParam({ name: 'id', description: 'Claim ID' })
  async updateClaimStatus(
    @Param('id') id: string,
    @Req() req: any,
    @Body() dto: UpdateClaimStatusDto,
  ) {
    if (req.user.role === UserRole.INSURANCE) {
      const scopedInsuranceId = await this.dashboardService.resolveInsuranceScope(
        req.user,
      );
      const claim = await this.claimsService.getClaimById(id);
      this.dashboardService.assertSameInsurance(
        claim.insuranceId,
        scopedInsuranceId,
        'claim',
      );
    }
    return this.claimsService.updateClaimStatus(id, dto);
  }

  @Post('claims/batch-pay')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Batch pay approved claims' })
  async batchPayClaims(@Req() req: any, @Body() dto: BatchPayClaimsDto) {
    const scopedInsuranceId = await this.dashboardService.resolveInsuranceScope(
      req.user,
    );
    return this.claimsService.batchPayClaims(dto, scopedInsuranceId);
  }

  @Get('pharmacies')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get pharmacy agreements' })
  @ApiQuery({ name: 'insuranceId', required: false })
  @ApiQuery({ name: 'pharmacyId', required: false })
  @ApiQuery({ name: 'status', required: false })
  async getAgreements(
    @Query('insuranceId') insuranceId?: string,
    @Query('pharmacyId') pharmacyId?: string,
    @Query('status') status?: string,
  ) {
    return this.pharmaciesService.getAgreements(
      insuranceId,
      pharmacyId,
      status,
    );
  }

  @Get('pharmacy/insurances')
  @Roles(UserRole.PHARMACY, UserRole.PHARMACY_OWNER, UserRole.PHARMACIST)
  @ApiOperation({
    summary: "List insurance providers and this pharmacy's agreements",
  })
  async getPharmacyInsuranceOptions(@Req() req: any) {
    return this.pharmaciesService.getPharmacyInsuranceOptions(
      req.user.pharmacyId,
    );
  }

  @Patch('pharmacy/insurances/:insuranceId')
  @Roles(UserRole.PHARMACY, UserRole.PHARMACY_OWNER)
  @ApiOperation({
    summary: 'Enable or disable an insurance agreement for this pharmacy',
  })
  async setPharmacyInsurance(
    @Param('insuranceId') insuranceId: string,
    @Body('enabled') enabled: boolean,
    @Req() req: any,
  ) {
    return this.pharmaciesService.setPharmacyInsurance(
      req.user.pharmacyId,
      insuranceId,
      Boolean(enabled),
      req.user.id,
    );
  }

  @Get('pharmacies/agreements/:id')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get agreement by ID' })
  @ApiParam({ name: 'id', description: 'Agreement ID' })
  async getAgreementById(@Param('id') id: string) {
    return this.pharmaciesService.getAgreementById(id);
  }

  @Post('pharmacies/agreement')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Create pharmacy agreement' })
  async createAgreement(@Body() dto: CreatePharmacyAgreementDto) {
    return this.pharmaciesService.createAgreement(dto);
  }

  @Patch('pharmacies/agreements/:id')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update pharmacy agreement' })
  @ApiParam({ name: 'id', description: 'Agreement ID' })
  async updateAgreement(
    @Param('id') id: string,
    @Body() dto: UpdatePharmacyAgreementDto,
  ) {
    return this.pharmaciesService.updateAgreement(id, dto);
  }

  @Get('pharmacies/:pharmacyId/claims-summary')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get pharmacy claims summary' })
  @ApiParam({ name: 'pharmacyId', description: 'Pharmacy ID' })
  async getPharmacyClaimsSummary(@Param('pharmacyId') pharmacyId: string) {
    return this.pharmaciesService.getPharmacyClaimsSummary(pharmacyId);
  }

  @Post('pharmacies/sync-tariffs/:insuranceId')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Sync tariff updates to pharmacies' })
  @ApiParam({ name: 'insuranceId', description: 'Insurance ID' })
  async syncTariffUpdates(@Param('insuranceId') insuranceId: string) {
    return this.pharmaciesService.syncTariffUpdates(insuranceId);
  }

  @Get('tariffs')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get medicine tariffs' })
  @ApiQuery({ name: 'insuranceId', required: false })
  @ApiQuery({ name: 'medicineId', required: false })
  @ApiQuery({ name: 'status', required: false })
  async getTariffs(
    @Query('insuranceId') insuranceId?: string,
    @Query('medicineId') medicineId?: string,
    @Query('status') status?: string,
  ) {
    return this.tariffsService.getTariffs(insuranceId, medicineId, status);
  }

  @Get('tariffs/:id')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get tariff by ID' })
  @ApiParam({ name: 'id', description: 'Tariff ID' })
  async getTariffById(@Param('id') id: string) {
    return this.tariffsService.getTariffById(id);
  }

  @Post('tariffs')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Set medicine tariff' })
  async setTariff(@Body() dto: SetMedicineTariffDto) {
    return this.tariffsService.setTariff(dto);
  }

  @Post('tariffs/batch')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Batch update tariffs' })
  async batchUpdateTariffs(@Body() dto: BatchUpdateTariffDto) {
    return this.tariffsService.batchUpdateTariffs(dto);
  }

  @Patch('tariffs/:id')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update tariff' })
  @ApiParam({ name: 'id', description: 'Tariff ID' })
  async updateTariff(
    @Param('id') id: string,
    @Body() dto: Partial<SetMedicineTariffDto>,
  ) {
    return this.tariffsService.updateTariff(id, dto);
  }

  @Get('tariffs/calculate-copay')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Calculate copay for medicine' })
  @ApiQuery({ name: 'insuranceId', required: true })
  @ApiQuery({ name: 'medicineId', required: true })
  @ApiQuery({ name: 'retailPrice', required: true, type: Number })
  async calculateCopay(
    @Query('insuranceId') insuranceId: string,
    @Query('medicineId') medicineId: string,
    @Query('retailPrice') retailPrice: string,
  ) {
    return this.tariffsService.calculateCopay(
      insuranceId,
      medicineId,
      parseFloat(retailPrice),
    );
  }

  @Get('patients')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get insured patients' })
  @ApiQuery({ name: 'insuranceId', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getPatients(
    @Req() req: any,
    @Query('insuranceId') insuranceId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const scopedInsuranceId = await this.dashboardService.resolveInsuranceScope(
      req.user,
      insuranceId,
    );
    return this.patientsService.getPatients(
      scopedInsuranceId,
      status,
      search,
      page ? parseInt(page) : 1,
      limit ? parseInt(limit) : 10,
    );
  }

  @Get('patients/:id')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get insured patient by ID' })
  @ApiParam({ name: 'id', description: 'Patient ID' })
  async getPatientById(@Param('id') id: string, @Req() req: any) {
    const patient = await this.patientsService.getPatientById(id);
    if (req.user.role === UserRole.INSURANCE) {
      const scopedInsuranceId = await this.dashboardService.resolveInsuranceScope(
        req.user,
      );
      this.dashboardService.assertSameInsurance(
        patient.insuranceId,
        scopedInsuranceId,
        'insured patient',
      );
    }
    return patient;
  }

  @Post('patients')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Register insured patient' })
  async registerPatient(
    @Req() req: any,
    @Body() dto: RegisterInsuredPatientDto,
  ) {
    const scopedInsuranceId = await this.dashboardService.resolveInsuranceScope(
      req.user,
      dto.insuranceId,
    );
    return this.patientsService.registerPatient({
      ...dto,
      ...(scopedInsuranceId ? { insuranceId: scopedInsuranceId } : {}),
    });
  }

  @Patch('patients/:id')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update insured patient' })
  @ApiParam({ name: 'id', description: 'Patient ID' })
  async updatePatient(
    @Param('id') id: string,
    @Req() req: any,
    @Body() dto: Partial<RegisterInsuredPatientDto>,
  ) {
    if (req.user.role === UserRole.INSURANCE) {
      const scopedInsuranceId = await this.dashboardService.resolveInsuranceScope(
        req.user,
      );
      const patient = await this.patientsService.getPatientById(id);
      this.dashboardService.assertSameInsurance(
        patient.insuranceId,
        scopedInsuranceId,
        'insured patient',
      );
    }
    return this.patientsService.updatePatient(id, dto);
  }

  @Get('patients/verify/:identifier')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Verify patient policy' })
  @ApiParam({ name: 'identifier', description: 'Policy number or national ID' })
  async verifyPolicy(@Param('identifier') identifier: string) {
    return this.patientsService.verifyPolicy({ policyNumber: identifier });
  }

  @Post('patients/verify')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Verify patient policy with details' })
  async verifyPolicyWithDetails(@Body() dto: VerifyPolicyDto) {
    return this.patientsService.verifyPolicy(dto);
  }

  @Get('patients/search/national-id/:nationalId')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Search patients by national ID' })
  @ApiParam({ name: 'nationalId', description: 'National ID' })
  async searchByNationalId(@Param('nationalId') nationalId: string) {
    return this.patientsService.searchByNationalId(nationalId);
  }

  @Get('providers')
  @Public()
  @ApiOperation({ summary: 'Get insurance providers' })
  async getProviders() {
    return this.dashboardService.getProviders();
  }

  @Get('providers/:id')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get insurance provider by ID' })
  @ApiParam({ name: 'id', description: 'Provider ID' })
  async getProviderById(@Param('id') id: string, @Req() req: any) {
    await this.dashboardService.resolveInsuranceScope(req.user, id);
    return this.dashboardService.getProviderById(id);
  }

  @Patch('providers/:id')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update insurance provider' })
  @ApiParam({ name: 'id', description: 'Provider ID' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        logoUrl: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
        address: { type: 'string' },
        defaultCoveragePercentage: { type: 'number', minimum: 0, maximum: 100 },
        defaultCopayPercentage: { type: 'number', minimum: 0, maximum: 100 },
        status: { type: 'string', enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'] },
        isActive: { type: 'boolean' },
      },
    },
  })
  async updateProvider(
    @Param('id') id: string,
    @Req() req: any,
    @Body() data: any,
  ) {
    return this.dashboardService.updateProvider(id, data, req.user);
  }

  @Post('calculate')
  @ApiOperation({
    summary: 'Calculate insurance payments for medicines',
    description:
      'Calculates insurance and patient payment amounts for one or more medicines based on coverage rules.',
  })
  @ApiBody({ type: CalculatePaymentsDto })
  async calculatePayments(@Body() dto: CalculatePaymentsDto) {
    return this.calculationService.calculatePayments(dto);
  }

  @Post('validate-patient')
  @ApiOperation({
    summary: 'Validate patient insurance coverage',
    description:
      'Verifies that a patient has valid insurance with a specific provider.',
  })
  @ApiBody({ type: ValidatePatientInsuranceDto })
  async validatePatientInsurance(@Body() dto: ValidatePatientInsuranceDto) {
    return this.calculationService.validatePatientInsurance(
      dto.patientId,
      dto.insuranceId,
    );
  }

  // --- Reports ---

  @Get('reports/monthly-summary')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Export Monthly Claims Summary (PDF)' })
  @ApiQuery({ name: 'insuranceId', required: true })
  async exportMonthlySummary(
    @Req() req: any,
    @Query('insuranceId') insuranceId: string,
    @Res() res: Response,
  ) {
    const scopedInsuranceId =
      (await this.dashboardService.resolveInsuranceScope(
        req.user,
        insuranceId,
      )) ?? insuranceId;
    await this.reportsService.generateMonthlySummary(scopedInsuranceId, res);
  }

  @Get('reports/payout-register')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Export Pharmacy Payout Register (CSV)' })
  @ApiQuery({ name: 'insuranceId', required: true })
  async exportPayoutRegister(
    @Req() req: any,
    @Query('insuranceId') insuranceId: string,
    @Res() res: Response,
  ) {
    const scopedInsuranceId =
      (await this.dashboardService.resolveInsuranceScope(
        req.user,
        insuranceId,
      )) ?? insuranceId;
    await this.reportsService.generatePayoutRegister(scopedInsuranceId, res);
  }

  @Get('reports/rejection-analysis')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Export Rejection Analysis Report (PDF)' })
  @ApiQuery({ name: 'insuranceId', required: true })
  async exportRejectionAnalysis(
    @Req() req: any,
    @Query('insuranceId') insuranceId: string,
    @Res() res: Response,
  ) {
    const scopedInsuranceId =
      (await this.dashboardService.resolveInsuranceScope(
        req.user,
        insuranceId,
      )) ?? insuranceId;
    await this.reportsService.generateRejectionAnalysis(scopedInsuranceId, res);
  }

  @Get('reports/coverage-audit')
  @Roles(UserRole.INSURANCE, UserRole.ADMIN)
  @ApiOperation({ summary: 'Export Insured Patient Coverage Audit (CSV)' })
  @ApiQuery({ name: 'insuranceId', required: true })
  async exportCoverageAudit(
    @Req() req: any,
    @Query('insuranceId') insuranceId: string,
    @Res() res: Response,
  ) {
    const scopedInsuranceId =
      (await this.dashboardService.resolveInsuranceScope(
        req.user,
        insuranceId,
      )) ?? insuranceId;
    await this.reportsService.generateCoverageAudit(scopedInsuranceId, res);
  }
}
