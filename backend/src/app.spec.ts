import 'reflect-metadata';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test, { after, before } from 'node:test';
import { ApolloDriver } from '@nestjs/apollo';
import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import sharp from 'sharp';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { Conversion } from './convert/conversion.entity';
import { ConvertModule } from './convert/convert.module';
import { User } from './users/user.entity';

// The real modules over HTTP, with only the database tables replaced.
const TAP_KEY = 'tap-test-key';
const users: any[] = [];
const userRepo = {
  findOne: async ({ where }: any) =>
    users.find((u) => Object.entries(where).every(([k, v]) => u[k] === v)) ?? null,
  create: (x: any) => ({ plan: 'free', ...x }),
  save: async (u: any) => {
    if (!u.id) users.push(Object.assign(u, { id: users.length + 1 }));
    return u;
  }
};
const conversionRepo = { create: (x: any) => x, save: async () => undefined };

const build = () =>
  Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      GraphQLModule.forRoot<any>({
        driver: ApolloDriver,
        autoSchemaFile: true,
        context: ({ req, res }: any) => ({ req, res })
      }),
      AuthModule,
      ConvertModule,
      BillingModule
    ]
  })
    .overrideProvider(getRepositoryToken(User))
    .useValue(userRepo)
    .overrideProvider(getRepositoryToken(Conversion))
    .useValue(conversionRepo)
    .compile();

let app: INestApplication;
let url: string;
let token: string;
let png: Buffer;

const gql = async (query: string, bearer = '') => {
  const res = await fetch(`${url}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
    body: JSON.stringify({ query })
  });
  return (await res.json()) as any;
};
const register = (email: string, password: string) =>
  gql(`mutation{register(input:{email:"${email}",password:"${password}"}){accessToken}}`);
const upload = (
  content: Buffer | string,
  type: string,
  fields: [string, string][],
  name = 'a.png',
  bearer = token
) => {
  const form = new FormData();
  form.append('file', new Blob([content as any], { type }), name);
  for (const [k, v] of fields) form.append(k, v);
  return fetch(`${url}/api/convert`, {
    method: 'POST',
    headers: { authorization: `Bearer ${bearer}` },
    body: form
  });
};

before(async () => {
  process.env.JWT_SECRET = 'test-secret';
  process.env.TAP_SECRET_KEY = TAP_KEY;
  app = (await build()).createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  token = (await register('a@example.com', 'long enough')).data.register.accessToken;
  png = await sharp({
    create: { width: 400, height: 200, channels: 3, background: 'red' }
  })
    .png()
    .toBuffer();
});
after(() => app.close());

test('does not start without JWT_SECRET', async () => {
  const saved = process.env.JWT_SECRET;
  try {
    delete process.env.JWT_SECRET;
    await assert.rejects(build(), /JWT_SECRET/);
    process.env.JWT_SECRET = '';
    await assert.rejects(build(), /secret/);
  } finally {
    process.env.JWT_SECRET = saved;
  }
});

test('refuses missing, forged and deleted-account tokens', async () => {
  const forged = new JwtService().sign({ sub: 1 }, { secret: 'dev-secret' });
  const deleted = app.get(JwtService, { strict: false }).sign({ sub: 999 });
  for (const bad of ['', forged, deleted]) {
    const res = await upload(png, 'image/png', [['targetFormat', 'png']], 'a.png', bad);
    assert.equal(res.status, 401);
  }
  assert.ok((await gql('{me{email}}', forged)).errors);
});

test('registration checks the email and password', async () => {
  assert.ok((await register('not-an-email', 'long enough')).errors);
  assert.ok((await register('b@example.com', 'short')).errors);
  assert.ok((await register('a@example.com', 'long enough')).errors);
  assert.equal(users.length, 1);
});

test('converts images and names the download safely', async () => {
  for (const format of ['jpeg', 'jpg', 'png', 'webp']) {
    const res = await upload(png, 'image/png', [['targetFormat', format]], 'a;b.png');
    assert.equal(res.status, 201, format);
    assert.equal(res.headers.get('content-disposition'), `attachment; filename="a;b.${format}"`);
    const { format: actual } = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
    assert.equal(actual, format === 'jpg' ? 'jpeg' : format);
  }
});

test('refuses bad fields and files that are not what they claim', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>';
  const bad: Parameters<typeof upload>[] = [
    [png, 'image/png', []],
    [png, 'image/png', [['targetFormat', 'exe']]],
    [png, 'image/png', [['targetFormat', 'png'], ['targetFormat', 'png']]],
    [png, 'image/png', [['targetFormat[a]', 'png']]],
    [png, 'image/png', [['targetFormat', 'png'], ['mode[]', 'paid']]],
    [png, 'image/png', [['targetFormat', 'pdf']]],
    [svg, 'image/png', [['targetFormat', 'png']]],
    ['not an image', 'image/png', [['targetFormat', 'png']]],
    ['<html></html>', 'application/msword', [['targetFormat', 'pdf']], 'a.doc']
  ];
  for (const args of bad) {
    assert.equal((await upload(...args)).status, 400, JSON.stringify(args.slice(1)));
  }
});

const charge = (status: string, userId = '1') => ({
  id: 'chg_1',
  status,
  amount: 9.9,
  currency: 'USD',
  reference: { gateway: 'gw', payment: 'pay' },
  transaction: { created: '1698392202943' },
  metadata: { userId }
});
const sign = (status: string, key = TAP_KEY) =>
  crypto
    .createHmac('sha256', key)
    .update(
      `x_idchg_1x_amount9.90x_currencyUSDx_gateway_referencegwx_payment_referencepayx_status${status}x_created1698392202943`
    )
    .digest('hex');
const webhook = async (body: unknown, hashstring: string) =>
  (
    await fetch(`${url}/api/billing/tap/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', hashstring },
      body: JSON.stringify(body)
    })
  ).status;

test('paid mode needs a payment that Tap signed, and works with the old token', async () => {
  const paid = () =>
    upload(png, 'image/png', [['targetFormat', 'png'], ['mode', 'paid']]);
  assert.equal((await paid()).status, 403);

  assert.equal(await webhook(charge('CAPTURED'), ''), 401);
  assert.equal(await webhook(charge('CAPTURED'), sign('CAPTURED', 'wrong')), 401);
  assert.equal(await webhook(charge('CAPTURED'), sign('DECLINED')), 401);
  assert.equal(await webhook({}, sign('CAPTURED')), 401);
  assert.equal(await webhook(charge('AUTHORIZED'), sign('AUTHORIZED')), 200);
  assert.equal(await webhook(charge('DECLINED'), sign('DECLINED')), 200);
  assert.equal((await paid()).status, 403);

  assert.equal(await webhook(charge('CAPTURED'), sign('CAPTURED')), 200);
  assert.equal((await paid()).status, 201);
  assert.equal((await gql('{me{plan}}', token)).data.me.plan, 'paid');
});

test('sign-in is limited to 10 tries a minute', async () => {
  const login = () =>
    gql('mutation{login(input:{email:"a@example.com",password:"wrong"}){accessToken}}');
  for (let i = 0; i < 10; i++) {
    assert.match((await login()).errors[0].message, /Invalid credentials/);
  }
  assert.match((await login()).errors[0].message, /Too Many Requests/);
});
