import {
  Injectable,
  UnauthorizedException,
  ConflictException
} from '@nestjs/common';
import { UsersService } from '../users/users.service';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { User, UserPlan } from '../users/user.entity';
import { from } from 'rxjs';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService
  ) {}

  private buildPayload(user: User) {
    return { sub: user.id, email: user.email };
  }

  async validateUser(email: string, password: string): Promise<User> {
    const user = await this.users.findByEmail(email);
    if (!user) throw new UnauthorizedException('Invalid credentials');

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) throw new UnauthorizedException('Invalid credentials');

    return user;
  }

  async login(email: string, password: string) {
    const user = await this.validateUser(email, password);
    const payload = this.buildPayload(user);
    return {
      access_token: this.jwt.sign(payload),
      user: { email: user.email}
    };
  }

  async register(email: string, password: string) {
    try {
      const user = await this.users.createUser(email, password);
      const payload = this.buildPayload(user);
      return {
        access_token: this.jwt.sign(payload),
        user: { email: user.email }
      };
    } catch (e: any) {
      throw new ConflictException(e.message || 'Cannot register');
    }
  }

  login$(email: string, password: string) {
    return from(this.login(email, password));
  }

  register$(email: string, password: string) {
    return from(this.register(email, password));
  }
}
