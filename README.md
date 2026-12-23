# 📦 File Converter

A full-stack file conversion app: sign in, upload a file, download it in another format.

- **Backend:** NestJS (REST for uploads, GraphQL for accounts), PostgreSQL with TypeORM
- **Frontend:** React, Vite, Material UI
- **Conversion:** LibreOffice (Word), sharp (images), PDFKit (text)
- **Payments:** Tap Payments
- **Deployment:** Docker Compose, with NGINX serving the frontend and forwarding the API

## Supported conversions

| From | To |
|---|---|
| DOC, DOCX | PDF |
| TXT (up to 1 MB) | PDF |
| JPEG, PNG, WebP, GIF, TIFF, AVIF | JPEG, PNG, WebP |

Files can be up to 20 MB. GIF and other animated images keep only the first frame. SVG is not accepted.

## Accounts and plans

- Every conversion needs an account.
- Free accounts get a small watermark on the result. Paid accounts do not.
- An account becomes paid when Tap confirms the payment through the webhook. The API can start a
  payment, but the website has no upgrade button yet.

## 🚀 Run everything with Docker

1. Copy `.env.example` to `.env` and choose the passwords.
2. Copy `backend/.env.example` to `backend/.env`. Set `JWT_SECRET` and `TAP_SECRET_KEY`.
   The backend does not start without them.
3. Start it:

```bash
docker compose up --build -d
```

Open http://localhost:5173. pgAdmin is on http://localhost:5050. pgAdmin and PostgreSQL accept
connections from this computer only.

`POSTGRES_PASSWORD` is used only when the database is first created. If you already have a `pgdata`
volume, keep its current password in `.env`, or change it in the database first.

Stop it with `docker compose down`.

## 🧪 Run it for development

You need Node.js 24, PostgreSQL, and LibreOffice for Word files. To use the PostgreSQL from Docker,
run `docker compose up -d postgres`.

```bash
cd backend
npm install
npm run start:dev      # http://localhost:5000
```

```bash
cd frontend
npm install
npm run dev            # http://localhost:5173
```

The database tables are created by the migrations in `backend/src/migrations`, which run when the
backend starts.

## ⚙️ Settings

`backend/.env`:

| Name | Meaning |
|---|---|
| `JWT_SECRET` | Required. Signs the login tokens. Generate one with `openssl rand -hex 32` |
| `TAP_SECRET_KEY` | Required. Tap Payments secret key |
| `TAP_CURRENCY`, `TAP_AMOUNT` | Price of the paid plan, default 9.99 USD |
| `TAP_REDIRECT_URL`, `TAP_POST_URL` | Where Tap sends the customer, and where it sends the webhook |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | PostgreSQL. Docker Compose sets these itself |
| `PORT` | Default 5000 |
| `CORS_ORIGIN` | Sites allowed to call the API, separated by commas. Default `http://localhost:5173` |
| `TRUST_PROXY` | Number of proxies in front of the backend. Docker Compose sets 1 |
| `LIBREOFFICE_PATH`, `LIBREOFFICE_TIMEOUT_MS` | Default `soffice` and 60000 |

`frontend/.env`: `VITE_API_BASE_URL`, default `http://localhost:5000`.

## 📁 API

`POST /api/convert`, multipart form, with an `Authorization: Bearer <token>` header:

| Field | Value |
|---|---|
| `file` | The file |
| `targetFormat` | `pdf`, `jpeg`, `jpg`, `png` or `webp` |
| `mode` | `free` (default) or `paid` |

The response is the converted file. It is `503` when two conversions are already running.

`POST /graphql`: `register`, `login` and `me`. Registering and signing in are each limited to 10
tries a minute per address.

`POST /api/billing/tap/create-charge` returns a Tap payment link. `POST /api/billing/tap/webhook`
receives the result from Tap and checks its signature.

## Checks

```bash
cd backend
npm run build
npm test
```

## 📝 License

MIT License.
