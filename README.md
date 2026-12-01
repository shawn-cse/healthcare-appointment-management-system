# Green Hospital — Clinical Appointment & Management System

Green Hospital is a web-based hospital appointment and management system. Patients book consultations and track tickets, doctors manage schedules and visits, receptionists handle front-desk bookings and cash payments, and administrators manage departments, rooms, staff, refunds, and reports.

**Tech Stack:** React · TypeScript · Vite · Express · Prisma · SQLite · pnpm

## Demo Login

| Role | Portal | Username | Email | Password |
| :--- | :--- | :--- | :--- | :--- |
| Administrator | Doctor & Staff | `admin` | `admin@greenhospital.local` | `abc123` |
| Doctor | Doctor & Staff | `karim` | `karim@gmail.com` | `abc123` |
| Receptionist | Doctor & Staff | `shirin` | `shirin.reception@gmail.com` | `abc123` |
| Patient | Patient | `patient1` | `patient.amin1@gmail.com` | `abc123` |

## Prerequisites (Windows)

Install **Node.js 22 LTS** in PowerShell, then reopen your terminal and install **pnpm**:

```powershell
winget install -e --id OpenJS.NodeJS.LTS
```

```powershell
npm install -g pnpm
node -v
pnpm -v
```

*(No administrator privileges, Docker, or separate database installation required.)*

## First Run

Open the project folder in VS Code and run:

```powershell
pnpm install
pnpm dev
```

- Automatically creates `.env`, generates Prisma Client, initializes the local SQLite database at `server/data/green_hospital.db`, and seeds the starter accounts on an empty database.
- Open `http://localhost:8000`.

## Reopen & Stop

Run `pnpm dev` whenever you reopen the project (all saved data persists in `server/data/green_hospital.db`):

```powershell
pnpm dev
```

Press `Ctrl + C` in the terminal to stop the servers.

## Rebuild After Code Changes

Stop any running server first (`Ctrl + C`), then rebuild and start:

```powershell
pnpm install
pnpm build
pnpm dev
```
