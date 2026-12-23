import {
  Body,
  Controller,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  Res,
  ForbiddenException,
  ValidationPipe
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConvertService } from './convert.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { ConvertInput } from './dto/convert.input';
import { CurrentUser } from '../common/decorators/user.decorator';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import { tap, mapTo } from 'rxjs/operators';

@Controller('api')
export class ConvertController {
  constructor(private readonly convert: ConvertService) {}

  @Post('convert')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 20 * 1024 * 1024 }
    })
  )
  convertFile(
    @UploadedFile() file: Express.Multer.File,
    @Body(ValidationPipe) { targetFormat, mode = 'free' }: ConvertInput,
    @CurrentUser() user: any,
    @Res() res: Response
  ): Observable<void> {
    // Checked here because guards run before the multipart body is parsed.
    if (mode === 'paid' && user.plan !== 'paid') {
      throw new ForbiddenException('Paid plan required to use paid mode');
    }

    return this.convert
      .convertFile$(file, targetFormat, mode, user.userId)
      .pipe(
        tap(({ buffer, mimeType, filename }) => {
          res.attachment(filename).type(mimeType);
          res.send(buffer);
        }),
        mapTo(undefined)
      );
  }
}
