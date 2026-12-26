import { AdminSettingsController } from './admin-settings.controller';
import { PrismaService } from '../common/prisma/prisma.service';

describe('AdminSettingsController', () => {
  let controller: AdminSettingsController;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      systemSetting: {
        findUnique: jest.fn(),
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    controller = new AdminSettingsController({
      prisma: mockPrisma,
    } as unknown as PrismaService);
  });

  it('returns default settings when no SystemSetting row exists', async () => {
    mockPrisma.systemSetting.findUnique.mockResolvedValue(null);
    const result = await controller.getSettings();
    expect(result).toEqual({
      apiUrl: '',
      sessionTimeout: 30,
      maintenanceMode: false,
      twoFactorEnabled: true,
    });
  });

  it('persists updated settings via systemSetting.upsert and returns merged values', async () => {
    mockPrisma.systemSetting.findUnique.mockResolvedValue({
      key: 'platform_settings',
      value: JSON.stringify({ sessionTimeout: 30, maintenanceMode: false }),
    });

    const updated = await controller.updateSettings({
      sessionTimeout: 45,
      maintenanceMode: true,
    });

    expect(mockPrisma.systemSetting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: 'platform_settings' },
      }),
    );
    expect(updated.sessionTimeout).toBe(45);
    expect(updated.maintenanceMode).toBe(true);
  });
});
