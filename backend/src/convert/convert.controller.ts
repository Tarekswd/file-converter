import {
  Body,
  Controller,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  Res,
  BadRequestException
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConvertService } from './convert.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PlanGuard } from '../common/guards/plan.guard';
import { CurrentUser } from '../common/decorators/user.decorator';
import { Response } from 'express';
import { Observable } from 'rxjs';
import { tap, mapTo } from 'rxjs/operators';

@Controller('api')
export class ConvertController {
  constructor(private readonly convert: ConvertService) {}

  @Post('convert')
  @UseGuards(JwtAuthGuard, PlanGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 20 * 1024 * 1024 }
    })
  )
  convertFile(
    @UploadedFile() file: Express.Multer.File,
    @Body('targetFormat') targetFormat: string,
    @Body('mode') mode: string,
    @CurrentUser() user: any,
    @Res() res: Response
  ): Observable<void> {
    if (!targetFormat) {
      throw new BadRequestException('targetFormat is required');
    }

    return this.convert
      .convertFile$(file, targetFormat, mode || 'free', user?.userId)
      .pipe(
        tap(({ buffer, mimeType, filename }) => {
          res.set({
            'Content-Type': mimeType,
            'Content-Disposition': `attachment; filename="${filename}"`
          });
          res.send(buffer);
        }),
        mapTo(undefined)
      );
  }
}
