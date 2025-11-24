import { Injectable, BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import PDFDocument from 'pdfkit';
import { PDFDocument as PdfLibDoc, rgb } from 'pdf-lib';
import * as fs from 'fs';
import { promises as fsp } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import {
  from,
  Observable,
  of,
  throwError
} from 'rxjs';
import {
  map,
  switchMap,
  catchError,
  finalize
} from 'rxjs/operators';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Conversion } from './conversion.entity';

const execAsync = promisify(exec);

@Injectable()
export class ConvertService {
  constructor(
    @InjectRepository(Conversion)
    private readonly convRepo: Repository<Conversion>
  ) {}

  convertFile$(
    file: Express.Multer.File,
    targetFormat: string,
    mode: string,
    userId?: number
  ): Observable<{ buffer: Buffer; mimeType: string; filename: string }> {
    if (!file) {
      return throwError(() => new BadRequestException('No file uploaded'));
    }

    const start = Date.now();
    const originalName = file.originalname;
    const baseName =
      originalName.split('.').slice(0, -1).join('.') || 'converted';
    const ext = originalName.split('.').pop()?.toLowerCase();
    const isFree = (mode || 'free').toLowerCase() === 'free';
    targetFormat = targetFormat.toLowerCase();

    const isWordLike =
      file.mimetype ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      file.mimetype === 'application/msword' ||
      ext === 'docx' ||
      ext === 'doc';

    let pipeline$: Observable<{
      buffer: Buffer;
      mimeType: string;
      filename: string;
    }>;

    // DOC/DOCX -> PDF via LibreOffice
    if (isWordLike && targetFormat === 'pdf') {
      pipeline$ = this.convertDocxToPdf$(file, baseName, ext || 'docx').pipe(
        switchMap((result) => {
          if (!isFree) return of(result);
          return from(this.applyWatermarkToPdf(result.buffer)).pipe(
            map((buffer) => ({ ...result, buffer }))
          );
        })
      );
    }
    // Image -> image (jpeg/png/webp) via sharp
    else if (file.mimetype.startsWith('image/')) {
      pipeline$ = from(this.convertImage(file.buffer, targetFormat)).pipe(
        switchMap(({ buffer }) => {
          const mimeType = this.getImageMime(targetFormat);
          if (!isFree) {
            return of({
              buffer,
              mimeType,
              filename: `${baseName}.${targetFormat}`
            });
          }
          return from(this.applyWatermarkToImage(buffer, targetFormat)).pipe(
            map((watermarked) => ({
              buffer: watermarked,
              mimeType,
              filename: `${baseName}.${targetFormat}`
            }))
          );
        })
      );
    }
    // TXT -> PDF via pdfkit
    else if (file.mimetype === 'text/plain' && targetFormat === 'pdf') {
      pipeline$ = from(this.convertTextToPdf(file.buffer, baseName)).pipe(
        switchMap((buffer) => {
          if (!isFree) {
            return of({
              buffer,
              mimeType: 'application/pdf',
              filename: `${baseName}.pdf`
            });
          }
          return from(this.applyWatermarkToPdf(buffer)).pipe(
            map((watermarked) => ({
              buffer: watermarked,
              mimeType: 'application/pdf',
              filename: `${baseName}.pdf`
            }))
          );
        })
      );
    } else {
      return throwError(
        () =>
          new BadRequestException(
            'Unsupported file type / target format combination'
          )
      );
    }

    // Log conversions (success/failure) into DB
    return pipeline$.pipe(
      switchMap(async (result) => {
        const duration = Date.now() - start;
        await this.logConversion({
          userId,
          file,
          targetFormat,
          mode,
          durationMs: duration,
          success: true
        });
        return result;
      }),
      catchError(async (err) => {
        const duration = Date.now() - start;
        await this.logConversion({
          userId,
          file,
          targetFormat,
          mode,
          durationMs: duration,
          success: false,
          failureReason: err?.message || 'Unknown error'
        });
        throw err;
      })
    );
  }

  private async logConversion(options: {
    userId?: number;
    file: Express.Multer.File;
    targetFormat: string;
    mode: string;
    success: boolean;
    failureReason?: string;
    durationMs?: number;
  }) {
    const conv = this.convRepo.create({
      originalName: options.file.originalname,
      sourceMime: options.file.mimetype || null,
      targetFormat: options.targetFormat.toLowerCase(),
      mode: (options.mode || 'free') as any,
      sizeBytes: options.file.size ?? null,
      durationMs: options.durationMs ?? null,
      success: options.success,
      failureReason: options.failureReason ?? null,
      user: options.userId ? ({ id: options.userId } as any) : null
    });
    await this.convRepo.save(conv);
  }

  // -------- DOCX -> PDF with LibreOffice (RxJS + temp dir) --------
  private convertDocxToPdf$(
    file: Express.Multer.File,
    baseName: string,
    extension: string
  ): Observable<{ buffer: Buffer; mimeType: string; filename: string }> {
    let tmpDir: string;
    const mkdtempPath = path.join(os.tmpdir(), 'convert-');

    return from(fsp.mkdtemp(mkdtempPath)).pipe(
      switchMap((dir) => {
        tmpDir = dir;
        const inputName = `input.${extension || 'docx'}`;
        const inputPath = path.join(tmpDir, inputName);
        const outputPdfPath = path.join(tmpDir, 'input.pdf');

        return from(fsp.writeFile(inputPath, file.buffer)).pipe(
          switchMap(() => {
            const sofficePath = process.env.LIBREOFFICE_PATH || 'soffice';
            const cmd = `"${sofficePath}" --headless --convert-to pdf --outdir "${tmpDir}" "${inputPath}"`;
            return from(execAsync(cmd));
          }),
          switchMap(() => from(fsp.readFile(outputPdfPath))),
          map((pdfBuffer: Buffer) => ({
            buffer: pdfBuffer,
            mimeType: 'application/pdf',
            filename: `${baseName}.pdf`
          }))
        );
      }),
      catchError((err) => {
        console.error('LibreOffice conversion error:', err);
        return throwError(
          () =>
            new BadRequestException(
              'Failed to convert DOC/DOCX to PDF via LibreOffice.'
            )
        );
      }),
      finalize(() => {
        if (tmpDir) {
          fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
        }
      })
    );
  }

  // -------- Image conversions --------
  private async convertImage(buffer: Buffer, targetFormat: string) {
    const fmt = targetFormat.toLowerCase();
    let instance = sharp(buffer);
    if (fmt === 'jpeg' || fmt === 'jpg') {
      instance = instance.jpeg();
    } else if (fmt === 'png') {
      instance = instance.png();
    } else if (fmt === 'webp') {
      instance = instance.webp();
    } else {
      throw new BadRequestException('Unsupported image target format');
    }
    const out = await instance.toBuffer();
    return { buffer: out };
  }

  private getImageMime(fmt: string): string {
    if (fmt === 'jpeg' || fmt === 'jpg') return 'image/jpeg';
    if (fmt === 'png') return 'image/png';
    if (fmt === 'webp') return 'image/webp';
    return 'application/octet-stream';
  }

  // -------- TXT -> PDF via pdfkit --------
  private async convertTextToPdf(
    buffer: Buffer,
    baseName: string
  ): Promise<Buffer> {
    const text = buffer.toString('utf8');
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'txtpdf-'));
    const outPath = path.join(tmpDir, `${baseName}.pdf`);

    await new Promise<void>((resolve, reject) => {
      const doc = new PDFDocument();
      const stream = fs.createWriteStream(outPath);
      doc.pipe(stream);
      doc.fontSize(12).text(text, { width: 450, align: 'left' });
      doc.end();
      stream.on('finish', () => resolve());
      stream.on('error', (err: any) => reject(err));
    });

    const outBuf = await fsp.readFile(outPath);
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    return outBuf;
  }

  // -------- Watermark helpers --------
  private async applyWatermarkToImage(
    buffer: Buffer,
    targetFormat: string
  ): Promise<Buffer> {
    const img = sharp(buffer);
    const meta = await img.metadata();
    const w = meta.width || 800;
    const h = meta.height || 600;

    const svg = `
      <svg width="${w}" height="${h}">
        <text x="${w - 20}" y="${h - 20}"
              font-size="24"
              text-anchor="end"
              fill="rgba(255,255,255,0.7)">
          Converted with Universal Converter (FREE)
        </text>
      </svg>
    `;

    const composited = await img
      .composite([{ input: Buffer.from(svg), gravity: 'southeast' }])
      .toFormat(targetFormat as any)
      .toBuffer();

    return composited;
  }

  private async applyWatermarkToPdf(buffer: Buffer): Promise<Buffer> {
    const pdfDoc = await PdfLibDoc.load(buffer);
    const pages = pdfDoc.getPages();
    const watermarkText = 'Converted with Universal Converter (FREE)';

    for (const page of pages) {
      const { width } = page.getSize();
      page.drawText(watermarkText, {
        x: width - 320,
        y: 20,
        size: 10,
        color: rgb(0.7, 0.7, 0.7)
      });
    }

    const bytes = await pdfDoc.save();      // Uint8Array
    return Buffer.from(bytes);              // convert to Buffer
  }
}
