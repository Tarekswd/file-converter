import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Request, Response } from 'express';

import { User } from './users/user.entity';
import { Conversion } from './convert/conversion.entity';

import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { ConvertModule } from './convert/convert.module';
import { BillingModule } from './billing/billing.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),

    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        type: 'postgres',
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT),
        username: process.env.DB_USER,
        password:String(process.env.DB_PASSWORD),
        database: process.env.DB_NAME,
        autoLoadEntities: true,
        migrations: [__dirname + '/migrations/*{.ts,.js}'],
        migrationsRun: true
      })
    }),

GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  autoSchemaFile: true,
  sortSchema: true,
  context: ({ req, res }: { req: Request; res: Response }) => ({ req, res }),
  path: '/graphql',
}),


    UsersModule,
    AuthModule,
    ConvertModule,
    BillingModule
  ]
})
export class AppModule {}
