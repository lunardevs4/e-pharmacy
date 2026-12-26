import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { UserRole } from '@generated/prisma';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../common/guards/roles.decorator';
import { PrismaService } from '../common/prisma/prisma.service';
import { sanitizeDeep } from '../common/security/security.util';

const PLATFORM_SETTINGS_KEY = 'platform_settings';

export class UpdatePlatformSettingsDto {
  @IsOptional()
  @IsString()
  apiUrl?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1440)
  sessionTimeout?: number;

  @IsOptional()
  @IsBoolean()
  maintenanceMode?: boolean;

  @IsOptional()
  @IsBoolean()
  twoFactorEnabled?: boolean;
}

const DEFAULT_SETTINGS = {
  apiUrl: '',
  sessionTimeout: 30,
  maintenanceMode: false,
  twoFactorEnabled: true,
};

@ApiTags('Admin Settings')
@Controller('api/v1/admin/settings')
@UseGuards(JwtAuthGuard)
@Roles(UserRole.ADMIN)
@ApiBearerAuth()
export class AdminSettingsController {
  constructor(private readonly prismaService: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Get platform settings (admin only)' })
  async getSettings() {
    const setting = await this.prismaService.prisma.systemSetting.findUnique({
      where: { key: PLATFORM_SETTINGS_KEY },
    });
    if (!setting) {
      return DEFAULT_SETTINGS;
    }
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(setting.value) };
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  @Put()
  @ApiOperation({ summary: 'Update platform settings (admin only)' })
  async updateSettings(@Body() dto: UpdatePlatformSettingsDto) {
    const safeDto = sanitizeDeep(dto);
    const current = await this.getSettings();
    const merged = {
      ...current,
      ...(safeDto.apiUrl !== undefined ? { apiUrl: safeDto.apiUrl } : {}),
      ...(safeDto.sessionTimeout !== undefined
        ? { sessionTimeout: safeDto.sessionTimeout }
        : {}),
      ...(safeDto.maintenanceMode !== undefined
        ? { maintenanceMode: safeDto.maintenanceMode }
        : {}),
      ...(safeDto.twoFactorEnabled !== undefined
        ? { twoFactorEnabled: safeDto.twoFactorEnabled }
        : {}),
    };

    await this.prismaService.prisma.systemSetting.upsert({
      where: { key: PLATFORM_SETTINGS_KEY },
      update: { value: JSON.stringify(merged) },
      create: { key: PLATFORM_SETTINGS_KEY, value: JSON.stringify(merged) },
    });

    return merged;
  }
}
