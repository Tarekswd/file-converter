import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConvertService } from './convert.service';
import { ConvertController } from './convert.controller';
import { Conversion } from './conversion.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Conversion])],
  providers: [ConvertService],
  controllers: [ConvertController]
})
export class ConvertModule {}
