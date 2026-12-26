import { ReminderWebhooksController } from './reminder-webhooks.controller';

describe('ReminderWebhooksController', () => {
  let controller: ReminderWebhooksController;
  let mockRemindersService: any;

  beforeEach(() => {
    mockRemindersService = {
      handleDeliveryStatusWebhook: jest.fn(),
    };

    controller = new ReminderWebhooksController(mockRemindersService);
  });

  it('should delegate delivery status callback to RemindersService', async () => {
    mockRemindersService.handleDeliveryStatusWebhook.mockResolvedValue({
      success: true,
      updated: true,
    });

    const payload = { id: 'ATXid_123', status: 'Delivered' };
    const result = await controller.handleDeliveryStatus(payload);

    expect(result).toEqual({ success: true, updated: true });
    expect(
      mockRemindersService.handleDeliveryStatusWebhook,
    ).toHaveBeenCalledWith(payload);
  });
});
