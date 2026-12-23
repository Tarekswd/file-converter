import { Field, InputType } from '@nestjs/graphql';
import { IsEmail, MaxLength, MinLength } from 'class-validator';

@InputType()
export class RegisterInput {
  @Field()
  @IsEmail()
  email!: string;

  // bcrypt ignores everything after 72 bytes
  @Field()
  @MinLength(8)
  @MaxLength(72)
  password!: string;
}
@InputType()
export class LoginInput {
  @Field()
  email!: string;

  @Field()
  password!: string;
}
