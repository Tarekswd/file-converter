import {
  Injectable,
  UnauthorizedException
} from '@nestjs/common';
import { UsersService } from '../users/users.service';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { User } from '../users/user.entity';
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
      user: { email: user.email, plan: user.plan }
    };
  }

  async register(email: string, password: string) {
    const user = await this.users.createUser(email, password);
    return {
      access_token: this.jwt.sign(this.buildPayload(user)),
      user: { email: user.email, plan: user.plan }
    };
  }

  login$(email: string, password: string) {
    return from(this.login(email, password));
  }

  register$(email: string, password: string) {
    return from(this.register(email, password));
  }
}
