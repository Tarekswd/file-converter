import { Resolver, Mutation, Args, Query } from '@nestjs/graphql';
import { AuthService } from './auth.service';
import { AuthPayload, UserType } from './auth.types';
import { RegisterInput, LoginInput } from './dto/auth.input';
import { Observable, map } from 'rxjs';
import { UseGuards } from '@nestjs/common';
import { GqlAuthGuard } from '../common/guards/gql-auth.guard';
import { CurrentUser } from '../common/decorators/user.decorator';

@Resolver()
export class AuthResolver {
  constructor(private readonly auth: AuthService) {}

  @Mutation(() => AuthPayload)
  register(
    @Args('input') input: RegisterInput
  ): Observable<AuthPayload> {
    return this.auth
      .register$(input.email, input.password)
      .pipe(
        map((res: any) => ({
          accessToken: res.access_token,
          user: {
            email: res.user.email
          }
        }))
      );
  }

  @Mutation(() => AuthPayload)
  login(
    @Args('input') input: LoginInput
  ): Observable<AuthPayload> {
    return this.auth.login$(input.email, input.password).pipe(
      map((res: any) => ({
        accessToken: res.access_token,
        user: {
          email: res.user.email
     
        }
      }))
    );
  }

  @Query(() => UserType)
  @UseGuards(GqlAuthGuard)
  me(@CurrentUser() user: any): UserType {
    return {
      email: user.email
    };
  }
}
