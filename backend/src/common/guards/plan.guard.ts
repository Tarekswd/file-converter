import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Request } from 'express';

@Injectable()
export class PlanGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const user = req.user as any;
    const modeRaw = (req.body as any)?.mode || 'free';
    const mode = modeRaw.toLowerCase();

    if (!user) {
      throw new ForbiddenException('Authentication required');
    }

    if (mode === 'paid' && user.plan !== 'paid') {
      throw new ForbiddenException('Paid plan required to use paid mode');
    }

    return true;
  }
}
