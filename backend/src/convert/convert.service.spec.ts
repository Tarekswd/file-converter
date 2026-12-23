import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { lastValueFrom } from 'rxjs';

// Stands in for LibreOffice. Installed before the service loads, because the service binds spawn on import.
const calls: string[][] = [];
let settings = '';
const realSpawn = childProcess.spawn as any;
childProcess.spawn = ((file: string, args: string[], options: any) => {
  if (file !== 'soffice') return realSpawn(file, args, options);
  calls.push(args);
  settings = fs.readFileSync(
    path.join(fileURLToPath(args[0].split('=')[1]), 'user', 'registrymodifications.xcu'),
    'utf8'
  );
  fs.writeFileSync(path.join(args[5], 'input.pdf'), '%PDF-fake');
  const child = new EventEmitter();
  setImmediate(() => child.emit('close', 0));
  return child;
}) as any;
const { ConvertService } = require('./convert.service');

const DOCX = Buffer.from('PK\x03\x04 word/document.xml');
const DOC = Buffer.concat([
  Buffer.from('d0cf11e0a1b11ae1', 'hex'),
  Buffer.from('WordDocument', 'utf16le')
]);

const repo = { create: (x: unknown) => x, save: async () => undefined };
const convert = (
  originalname: string,
  buffer: Buffer,
  mimetype = 'application/msword',
  service = new ConvertService(repo)
) =>
  lastValueFrom<any>(
    service.convertFile$(
      { originalname, mimetype, buffer, size: buffer.length },
      'pdf',
      'paid'
    )
  );

test('shell characters in the file name do not run a command', async () => {
  const cwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inject-'));
  process.chdir(dir);
  try {
    for (const name of [
      'a.$(mkdir pwned)',
      'a.`mkdir pwned`',
      'a.docx"; mkdir pwned; "',
      'a.docx" & mkdir pwned & "'
    ]) {
      calls.length = 0;
      await convert(name, DOCX).catch(() => undefined);
      assert.deepEqual(fs.readdirSync(dir), [], `command ran for ${name}`);
      assert.equal(calls.length, 1, name);
      assert.equal(path.basename(calls[0][6]), 'input.docx');
    }
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the Word type comes from the content, not the name', async () => {
  calls.length = 0;
  await convert('report.docx', DOC);
  assert.equal(path.basename(calls[0][6]), 'input.doc');
});

test('other content named .docx never reaches LibreOffice', async () => {
  calls.length = 0;
  for (const content of ['<html></html>', '{\\rtf1}', 'PK\x03\x04 xl/workbook.xml']) {
    await assert.rejects(convert('a.docx', Buffer.from(content)), { status: 400 });
  }
  assert.equal(calls.length, 0);
});

test('LibreOffice starts with outside links, macros and active content blocked', async () => {
  settings = '';
  await convert('a.docx', DOCX);
  for (const name of [
    'BlockUntrustedRefererLinks',
    'DisableMacrosExecution',
    'DisableActiveContent'
  ]) {
    assert.match(settings, new RegExp(`"${name}" oor:op="fuse"><value>true<`));
  }
});

test('text to PDF works and limits its input', async () => {
  const text = (b: Buffer) => convert('../../missing/x.txt', b, 'text/plain');
  const { buffer } = await text(Buffer.from('hello'));
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
  await assert.rejects(text(Buffer.from('a\0b')), { status: 400 });
  await assert.rejects(text(Buffer.alloc(1024 * 1024 + 1, 'a')), { status: 400 });
});

test('a third simultaneous conversion is refused, later ones work', async () => {
  const service = new ConvertService(repo);
  const run = () => convert('a.docx', DOCX, undefined, service);
  const results = await Promise.allSettled([run(), run(), run()]);
  assert.deepEqual(
    results.map((r) => (r.status === 'rejected' ? r.reason.status : 'ok')),
    ['ok', 'ok', 503]
  );
  await run();
});

test(
  'a stuck LibreOffice is stopped together with its children',
  { skip: process.platform === 'win32' && 'needs process groups' },
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stuck-'));
    const pidFile = path.join(dir, 'pid');
    const fake = path.join(dir, 'fake-soffice');
    fs.writeFileSync(fake, `#!/bin/sh\nsleep 30 &\necho $! > ${pidFile}\nwait\n`, {
      mode: 0o755
    });
    process.env.LIBREOFFICE_PATH = fake;
    process.env.LIBREOFFICE_TIMEOUT_MS = '500';
    try {
      await assert.rejects(convert('a.docx', DOCX), { status: 400 });
      const pid = fs.readFileSync(pidFile, 'utf8').trim();
      // A killed process may stay listed as a zombie until its parent collects it.
      const state = fs.existsSync(`/proc/${pid}/stat`)
        ? fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0]
        : 'gone';
      assert.ok(['gone', 'Z', 'X'].includes(state), state);
    } finally {
      delete process.env.LIBREOFFICE_PATH;
      delete process.env.LIBREOFFICE_TIMEOUT_MS;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
