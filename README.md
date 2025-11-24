📦 File Converter — Full-Stack Application

A full-stack file conversion platform built using:

Backend: NestJS

Frontend: React + Vite

Deployment: Docker & Docker Compose

Features: Upload any document → Convert → Download output (PDF, etc.)

🗂️ Project Structure
/
├── backend/
│   ├── src/
│   ├── .env
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   └── ...
│
├── frontend/
│   ├── src/
│   ├── public/
│   ├── .env
│   ├── Dockerfile
│   ├── index.html
│   ├── vite.config.js
│   └── ...
│
└── docker-compose.yml


Both frontend and backend are fully dockerized and orchestrated via Docker Compose.

🚀 Development Setup
1️⃣ Install dependencies
Backend:
cd backend
npm install

Frontend:
cd ../frontend
npm install

🧪 Running Locally (Without Docker)
Start Backend (NestJS)
cd backend
npm run start:dev


Backend runs at:

➡️ http://localhost:3000

Start Frontend (Vite)
cd frontend
npm run dev


Frontend runs at:

➡️ http://localhost:5173

🏭 Running in Production (Docker)

Make sure Docker Desktop is running.

In the root folder:

docker-compose up --build -d


This will automatically:

Build backend

Build frontend

Serve frontend via NGINX

Expose backend API

Stop containers:

docker-compose down

⚙️ Environment Variables
Backend (backend/.env)
PORT=3000

Frontend (frontend/.env)

Example:

VITE_API_URL=http://localhost:3000


For production with reverse proxy:

VITE_API_URL=/api

📁 API Endpoint
POST /api/convert

Request:
multipart/form-data

file: <your-file>


Response:
PDF or converted file buffer.

🛠️ Technologies Used
Backend

NestJS

Multer (file upload)

office-to-pdf / LibreOffice converters

Node.js

Frontend

React

Vite

Axios

Tailwind (optional if added)

Deployment

Docker

Docker Compose

NGINX (serving frontend + proxying API)

🧑‍🏫 Development Commands
Backend
npm run start:dev
npm run build
npm run start:prod

Frontend
npm run dev
npm run build
npm run preview

📦 Docker Commands
Build only backend:
docker build -t converter-backend ./backend

Build only frontend:
docker build -t converter-frontend ./frontend

📝 License

MIT License.