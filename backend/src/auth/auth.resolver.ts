import { Resolver, Mutation, Args, Query } from '@nestjs/graphql';
import { AuthService } from './auth.service';
import { AuthPayload, UserType } from './auth.types';
import { RegisterInput, LoginInput } from './dto/auth.input';
import { Observable, map } from 'rxjs';
import { UseGuards, ValidationPipe } from '@nestjs/common';
import { GqlAuthGuard } from '../common/guards/gql-auth.guard';
import { GqlThrottlerGuard } from '../common/guards/gql-throttler.guard';
import { CurrentUser } from '../common/decorators/user.decorator';

@Resolver()
export class AuthResolver {
  constructor(private readonly auth: AuthService) {}

  @Mutation(() => AuthPayload)
  @UseGuards(GqlThrottlerGuard)
  register(
    @Args('input', ValidationPipe) input: RegisterInput
  ): Observable<AuthPayload> {
    return this.auth
      .register$(input.email, input.password)
      .pipe(
        map((res: any) => ({
          accessToken: res.access_token,
          user: res.user
        }))
      );
  }

  @Mutation(() => AuthPayload)
  @UseGuards(GqlThrottlerGuard)
  login(
    @Args('input') input: LoginInput
  ): Observable<AuthPayload> {
    return this.auth.login$(input.email, input.password).pipe(
      map((res: any) => ({
        accessToken: res.access_token,
        user: res.user
      }))
    );
  }

  @Query(() => UserType)
  @UseGuards(GqlAuthGuard)
  me(@CurrentUser() user: any): UserType {
    return {
      email: user.email,
      plan: user.plan
    };
  }
}
