import {
  Controller,
  Post,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { Public } from '../common/guards/public.decorator';
import { RemindersService } from './reminders.service';
import {
  DeliveryStatusWebhookDto,
} from './dto/reminders.dto';

@ApiTags('Reminder Webhooks')
@Controller('api/v1/reminders/webhooks')
export class ReminderWebhooksController {
  private readonly logger = new Logger(ReminderWebhooksController.name);

  constructor(private readonly remindersService: RemindersService) {}

  private assertWebhookSecret(
    smsSecret?: string,
    esmsSecret?: string,
    authHeader?: string,
  ) {
    const expectedSecret =
      process.env.SMS_WEBHOOK_SECRET?.trim() ||
      process.env.ESMS_WEBHOOK_SECRET?.trim();

    if (!expectedSecret && process.env.NODE_ENV !== 'production') {
      return;
    }

    const providedSecret =
      smsSecret ||
      esmsSecret ||
      (authHeader ? authHeader.replace(/^Bearer\s+/i, '').trim() : undefined);

    if (!expectedSecret || providedSecret !== expectedSecret) {
      this.logger.warn('Unauthorized reminder webhook attempt rejected');
      throw new UnauthorizedException('Invalid or missing webhook signature');
    }
  }

  @Public()
  @Post('delivery-status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Receive SMS delivery status callback from provider',
    description:
      'Public webhook receiving status callbacks from Africa’s Talking or mock provider.',
  })
  @ApiResponse({ status: 200, description: 'Delivery status processed' })
  async handleDeliveryStatus(
    @Body() body: DeliveryStatusWebhookDto,
    @Headers('x-sms-webhook-secret') smsSecret?: string,
    @Headers('x-esms-webhook-secret') esmsSecret?: string,
    @Headers('authorization') authHeader?: string,
  ) {
    this.assertWebhookSecret(smsSecret, esmsSecret, authHeader);
    this.logger.log(
      `Received SMS delivery status webhook: ${JSON.stringify(body)}`,
    );
    return this.remindersService.handleDeliveryStatusWebhook(body);
  }
}
