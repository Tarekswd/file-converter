import { Controller, Post, UseGuards, Req } from '@nestjs/common';
import { BillingService } from './billing.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { Request } from 'express';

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
  async tapWebhook(@Req() req: Request) {
    const rawBody = req.body as Buffer;
    const hashHeader = req.headers['hashstring'];

    this.billing.verifyTapHash(rawBody, hashHeader);
    const bodyJson = JSON.parse(rawBody.toString('utf8'));
    await this.billing.processTapWebhookBody(bodyJson);

    return { received: true };
  }
}
