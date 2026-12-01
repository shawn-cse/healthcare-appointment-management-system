# Green Hospital — Clinical Appointment & Management System

Green Hospital is a self-hosted, web-based hospital appointment and management platform for specialist consultations, chamber and room scheduling, front desk booking, payments and refunds, complaints and support, and patient portal services.

## Demo Login

| Role | Username | Email | Password | Access |
| :--- | :--- | :--- | :--- | :--- |
| Admin | `admin` | `admin@greenhospital.local` | `abc123` | Full dashboard access |
| Doctor | `karim` | `karim@gmail.com` | `abc123` | Schedule & consultation workspace |
| Receptionist | `shirin` | `shirin.reception@gmail.com` | `abc123` | Front desk booking & check-in |
| Patient | `patient1` | `patient.amin1@gmail.com` | `abc123` | Patient portal & booking |

## 1. Prerequisite Setup

Install **VS Code**, **Node.js 22 LTS**, and **pnpm** (no administrator privileges, Docker, or PostgreSQL needed):

```powershell
winget install -e --id OpenJS.NodeJS.LTS
npm install -g pnpm
```

Verify installation:

```powershell
node -v
pnpm -v
```

## 2. First Time Project Open

Open the project folder in VS Code and run:

```bash
pnpm install
pnpm dev
```

*(Automatically sets up `.env`, generates Prisma Client, creates the persistent SQLite database at `server/data/green_hospital.db`, seeds starter accounts, and starts the app.)*

Open `http://localhost:8000`.

## 3. Reopen Project

To start the project again later (all saved data is preserved):

```bash
pnpm dev
```

To stop the servers, press `Ctrl + C` in the terminal.

## 4. Rebuild After Code Change

After updating source code or dependencies, typecheck, test, rebuild, and restart:

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm dev
```

## Essential Links

- **Web UI:** `http://localhost:8000`
- **API Health:** `http://localhost:8000/health` (or `http://localhost:5000/health`)
