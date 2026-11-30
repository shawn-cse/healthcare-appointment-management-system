# Green Hospital — Clinical Appointment & Management System

Green Hospital is a self-hosted, web-based hospital appointment and management platform for specialist consultations, chamber and room scheduling, front desk booking, payments and refunds, complaints and support, and patient portal services.

## Demo Credentials

| Role | Username | Email | Password | Access |
| :--- | :--- | :--- | :--- | :--- |
| Admin | `admin` | `admin@greenhospital.local` | `abc123` | Full dashboard access |
| Doctor | `karim` | `karim@gmail.com` | `abc123` | Schedule & consultation workspace |
| Receptionist | `shirin` | `shirin.reception@gmail.com` | `abc123` | Front desk booking & check-in |
| Patient | `patient1` | `patient.amin1@gmail.com` | `abc123` | Patient portal & booking |

## Docker Setup

1. Install VS Code.
2. Install WSL:

   ```powershell
   wsl --install
   ```

3. Restart your computer.
4. Install Docker Desktop:

   ```powershell
   winget install -e --id Docker.DockerDesktop
   ```

5. Launch Docker Desktop.

## Start / Open Project

Open project in VS Code and run:

```powershell
Copy-Item .env.example .env
```

Build and start containers:

```powershell
docker compose up -d --build
```

Seed demo data (for a fresh empty database):

```powershell
docker compose exec -e SEED_STARTER_PASSWORD=abc123 api npm run seed
```

Open `http://localhost:8000`.

## Close / Stop Project

```powershell
docker compose down
```

## Essential Links

- Web UI (Docker): `http://localhost:8000` (`Green_Hospital`)
- API Health (Docker): `http://localhost:8000/health` (`Green_Hospital_API`)
- Web UI (Without Docker): `http://localhost:5173`
- API Health (Without Docker): `http://localhost:5000/health`

---

## Manual Setup (Without Docker)

If you do not have Docker, run PostgreSQL, the Express API, and the Vite frontend directly on your machine:

### 1. Install Prerequisites

- Install **VS Code**, **Node.js (v20 or v22 LTS)**, and **PostgreSQL 16**:

  ```powershell
  winget install -e --id OpenJS.NodeJS.LTS
  winget install -e --id PostgreSQL.PostgreSQL.16
  ```

### 2. Create the PostgreSQL Database

Open SQL Shell (`psql`) as `postgres` and run:

```sql
CREATE USER green_user WITH PASSWORD 'change_this_database_password';
CREATE DATABASE green_hospital OWNER green_user;
```

### 3. Configure `server/.env`

Copy `.env.example` into `server\.env`:

```powershell
Copy-Item .env.example server\.env
```

Edit `server\.env` and update these values for local execution:

```env
DATABASE_HOST=localhost
PUBLIC_BASE_URL=http://localhost:5173
```

*(Also ensure `DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_NAME`, and `JWT_SECRET` match your local setup.)*

### 4. Install & Start Backend (`server` — Terminal 1)

```powershell
cd server
npm install
npx prisma generate
npm run seed
npm run dev
```

*(Note: `npm run seed` is optional — omit it for a clean database; `npm run dev` initializes the PostgreSQL schema automatically on first run and starts the API on `http://localhost:5000`.)*

### 5. Install & Start Frontend (`client` — Terminal 2)

```powershell
cd client
npm install
npm run dev
```

Open `http://localhost:5173` (`vite` proxies `/api`, `/health`, `/media`, and `/payments` to `http://localhost:5000`).

### 6. Optional Background Scheduler (`server` — Terminal 3)

```powershell
cd server
npx tsx src/worker.ts
```

### 7. Verify & Stop

- **Health Check:** Open `http://localhost:5000/health` (or `http://localhost:5173/health`) — returns `{"status":"ok","db":"connected"}`.
- **Stop Servers:** Press `Ctrl + C` in each terminal.
