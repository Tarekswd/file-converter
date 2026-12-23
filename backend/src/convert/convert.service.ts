import {
  Injectable,
  BadRequestException,
  ServiceUnavailableException
} from '@nestjs/common';
import sharp from 'sharp';
import PDFDocument from 'pdfkit';
import { PDFDocument as PdfLibDoc, rgb } from 'pdf-lib';
import { promises as fsp } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawn } from 'child_process';
import { pathToFileURL } from 'url';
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

// shortcut: counted per server process, use a job queue when running several instances
const MAX_ACTIVE_CONVERSIONS = 2;
const MAX_TEXT_BYTES = 1024 * 1024;
const IMAGE_INPUTS = ['jpeg', 'png', 'webp', 'gif', 'tiff', 'heif'];
// Uploaded documents must not load outside addresses or local files, run macros, or start embedded objects.
const SOFFICE_SETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
${['BlockUntrustedRefererLinks', 'DisableMacrosExecution', 'DisableActiveContent']
  .map(
    (name) =>
      `<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="${name}" oor:op="fuse"><value>true</value></prop></item>`
  )
  .join('\n')}
</oor:items>
`;
const OLE_MAGIC = Buffer.from('d0cf11e0a1b11ae1', 'hex');

@Injectable()
export class ConvertService {
  private active = 0;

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

    if (this.active >= MAX_ACTIVE_CONVERSIONS) {
      return throwError(
        () =>
          new ServiceUnavailableException(
            'Too many conversions are running. Try again in a moment.'
          )
      );
    }

    const start = Date.now();
    const originalName = file.originalname;
    const baseName =
      originalName.split('.').slice(0, -1).join('.') || 'converted';
    const isFree = mode !== 'paid';

    const wordType = this.detectWordType(file.buffer);

    let pipeline$: Observable<{
      buffer: Buffer;
      mimeType: string;
      filename: string;
    }>;

    // DOC/DOCX -> PDF via LibreOffice
    if (wordType && targetFormat === 'pdf') {
      pipeline$ = this.convertDocxToPdf$(file, baseName, wordType).pipe(
        switchMap((result) => {
          if (!isFree) return of(result);
          return from(this.applyWatermarkToPdf(result.buffer)).pipe(
            map((buffer) => ({ ...result, buffer }))
          );
        })
      );
    }
    // Image -> image (jpeg/png/webp) via sharp
    else if (targetFormat !== 'pdf') {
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
    else if (file.mimetype === 'text/plain' && !file.buffer.includes(0)) {
      if (file.buffer.length > MAX_TEXT_BYTES) {
        return throwError(
          () => new BadRequestException('Text files can be at most 1 MB')
        );
      }
      pipeline$ = from(this.convertTextToPdf(file.buffer)).pipe(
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

    this.active++;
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
      }),
      finalize(() => {
        this.active--;
      })
    );
  }

  // Trusts the content, not the name or mimetype, because LibreOffice opens many riskier formats.
  private detectWordType(buffer: Buffer): 'doc' | 'docx' | null {
    if (buffer.subarray(0, 2).toString() === 'PK') {
      return buffer.includes('word/document') ? 'docx' : null;
    }
    return buffer.subarray(0, 8).equals(OLE_MAGIC) &&
      buffer.includes('WordDocument', 0, 'utf16le')
      ? 'doc'
      : null;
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
      targetFormat: options.targetFormat,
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
    extension: 'doc' | 'docx'
  ): Observable<{ buffer: Buffer; mimeType: string; filename: string }> {
    let tmpDir: string;
    const mkdtempPath = path.join(os.tmpdir(), 'convert-');

    return from(fsp.mkdtemp(mkdtempPath)).pipe(
      switchMap((dir) => {
        tmpDir = dir;
        const inputName = `input.${extension}`;
        const inputPath = path.join(tmpDir, inputName);
        const outputPdfPath = path.join(tmpDir, 'input.pdf');
        // Own profile per run: LibreOffice cannot share one between simultaneous conversions.
        const profileDir = path.join(tmpDir, 'profile');

        return from(this.writeSofficeFiles(profileDir, inputPath, file.buffer)).pipe(
          switchMap(() => {
            const profile = pathToFileURL(profileDir);
            return from(
              this.runSoffice([
                `-env:UserInstallation=${profile}`,
                '--headless',
                '--convert-to',
                'pdf',
                '--outdir',
                tmpDir,
                inputPath
              ])
            );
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

  private async writeSofficeFiles(profileDir: string, inputPath: string, content: Buffer) {
    const userDir = path.join(profileDir, 'user');
    await fsp.mkdir(userDir, { recursive: true });
    await fsp.writeFile(path.join(userDir, 'registrymodifications.xcu'), SOFFICE_SETTINGS);
    await fsp.writeFile(inputPath, content);
  }

  private runSoffice(args: string[]): Promise<void> {
    const isWindows = process.platform === 'win32';
    return new Promise((resolve, reject) => {
      // Own process group, so a timeout also stops the processes soffice starts.
      const child = spawn(process.env.LIBREOFFICE_PATH || 'soffice', args, {
        detached: !isWindows,
        stdio: 'ignore'
      });
      const timer = setTimeout(() => {
        try {
          if (isWindows) child.kill();
          else process.kill(-child.pid!, 'SIGKILL');
        } catch {
          // It exited just before the timeout.
        }
      }, Number(process.env.LIBREOFFICE_TIMEOUT_MS) || 60_000);
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`LibreOffice stopped with ${signal || code}`));
      });
    });
  }

  // -------- Image conversions --------
  private async convertImage(buffer: Buffer, targetFormat: string) {
    const fmt = targetFormat;
    let instance = sharp(buffer);
    const { format } = await instance.metadata().catch(() => ({ format: '' }));
    if (!IMAGE_INPUTS.includes(format || '')) {
      throw new BadRequestException('The file is not a supported image');
    }
    if (fmt === 'jpeg' || fmt === 'jpg') {
      instance = instance.jpeg();
    } else if (fmt === 'png') {
      instance = instance.png();
    } else if (fmt === 'webp') {
      instance = instance.webp();
    } else {
      throw new BadRequestException('Unsupported image target format');
    }
    const out = await instance.toBuffer().catch(() => {
      throw new BadRequestException('The image could not be read');
    });
    return { buffer: out };
  }

  private getImageMime(fmt: string): string {
    if (fmt === 'jpeg' || fmt === 'jpg') return 'image/jpeg';
    if (fmt === 'png') return 'image/png';
    if (fmt === 'webp') return 'image/webp';
    return 'application/octet-stream';
  }

  // -------- TXT -> PDF via pdfkit --------
  private async convertTextToPdf(buffer: Buffer): Promise<Buffer> {
    const text = buffer.toString('utf8');
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument();
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.fontSize(12).text(text, { width: 450, align: 'left' });
      doc.end();
    });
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
