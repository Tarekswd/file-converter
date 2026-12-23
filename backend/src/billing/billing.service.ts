import {
  Injectable,
  BadRequestException,
  UnauthorizedException
} from '@nestjs/common';
import * as crypto from 'crypto';
import { UsersService } from '../users/users.service';

// Tap signs amounts with the currency's own number of decimals.
const THREE_DECIMAL_CURRENCIES = ['BHD', 'JOD', 'KWD', 'OMR'];

@Injectable()
export class BillingService {
  private readonly tapSecretKey: string;
  private readonly currency: string;
  private readonly amount: number;
  private readonly redirectUrl: string;
  private readonly postUrl: string;

  constructor(private readonly users: UsersService) {
    this.tapSecretKey = process.env.TAP_SECRET_KEY || '';
    this.currency = process.env.TAP_CURRENCY || 'USD';
    this.amount = Number(process.env.TAP_AMOUNT || '9.99');
    this.redirectUrl =
      process.env.TAP_REDIRECT_URL || 'http://localhost:5173/tap/return';
    this.postUrl =
      process.env.TAP_POST_URL ||
      'http://localhost:5000/api/billing/tap/webhook';

    if (!this.tapSecretKey) {
      throw new Error('TAP_SECRET_KEY is not set');
    }
  }

  async createTapCharge(userId: number): Promise<string> {
    const user = await this.users.findById(userId);
    if (!user) throw new BadRequestException('User not found');

    const body = {
      amount: this.amount,
      currency: this.currency,
      threeDSecure: true,
      save_card: false,
      customer_initiated: true,
      description: 'Universal File Converter - Paid plan',
      metadata: {
        userId: user.id.toString()
      },
      reference: {
        transaction: `txn_user_${user.id}_${Date.now()}`,
        order: `ord_user_${user.id}_${Date.now()}`
      },
      receipt: {
        email: true,
        sms: false
      },
      customer: {
        first_name: user.email.split('@')[0],
        last_name: '',
        email: user.email
      },
      source: {
        id: 'src_all'
      },
      post: {
        url: this.postUrl
      },
      redirect: {
        url: this.redirectUrl
      }
    };

    const res = await fetch('https://api.tap.company/v2/charges/', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.tapSecretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    const data: any = await res.json();
    if (!res.ok) {
      console.error('Tap charge error:', data);
      throw new BadRequestException('Failed to create Tap charge');
    }

    const url = data?.transaction?.url;
    if (!url) {
      throw new BadRequestException('Tap charge did not return a transaction url');
    }

    return url;
  }

  // https://developers.tap.company/docs/webhook: Tap signs these fields, not the raw body
  verifyTapHash(body: any, receivedHash?: string): void {
    if (!receivedHash) {
      throw new UnauthorizedException('Missing Tap hashstring header');
    }

    const decimals = THREE_DECIMAL_CURRENCIES.includes(body?.currency) ? 3 : 2;
    const signed =
      `x_id${body?.id}` +
      `x_amount${Number(body?.amount).toFixed(decimals)}` +
      `x_currency${body?.currency}` +
      `x_gateway_reference${body?.reference?.gateway ?? ''}` +
      `x_payment_reference${body?.reference?.payment ?? ''}` +
      `x_status${body?.status}` +
      `x_created${body?.transaction?.created ?? ''}`;
    const computed = crypto
      .createHmac('sha256', this.tapSecretKey)
      .update(signed)
      .digest('hex');

    const a = Buffer.from(computed, 'utf8');
    const b = Buffer.from(receivedHash, 'utf8');

    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Invalid Tap webhook signature');
    }
  }

  async processTapWebhookBody(body: any): Promise<void> {
    const status: string | undefined = body?.status;
    const meta = body?.metadata || {};
    const userIdStr = meta.userId as string | undefined;

    if (!status || !userIdStr) {
      console.warn('Tap webhook missing status or userId');
      return;
    }

    const userId = Number(userIdStr);
    if (Number.isNaN(userId)) {
      console.warn('Tap webhook invalid userId:', userIdStr);
      return;
    }

    // AUTHORIZED only holds the money, so it does not unlock the plan.
    if (status === 'CAPTURED') {
      await this.users.updatePlan(userId, 'paid');
      console.log(`User ${userId} upgraded to paid via Tap.`);
    } else {
      console.log(`Tap webhook status for user ${userId}: ${status}`);
    }
  }
}
