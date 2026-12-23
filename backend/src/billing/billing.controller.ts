import { Body, Controller, Headers, HttpCode, Post, UseGuards, Req } from '@nestjs/common';
import { BillingService } from './billing.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

@Controller('api/billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Post('tap/create-charge')
  @UseGuards(JwtAuthGuard)
  async createCharge(@Req() req: any) {
    const url = await this.billing.createTapCharge(req.user.userId);
    return { url };
  }

  @Post('tap/webhook')
  @HttpCode(200)
  async tapWebhook(@Body() body: any, @Headers('hashstring') hash?: string) {
    this.billing.verifyTapHash(body, hash);
    await this.billing.processTapWebhookBody(body);

    return { received: true };
  }
}
