# Green Hospital

Green Hospital is a hospital appointment and management system. Patients book consultations, doctors manage schedules and visit outcomes, receptionists book and collect payments, and administrators manage the hospital and review reports.

**Stack** ? React, TypeScript, Vite, Express, Prisma, SQLite, and pnpm.

## Prerequisites

- Node.js 22 LTS or newer and pnpm 9 or newer.
- A terminal and a browser. SQLite runs locally with the application.

On Windows, install Node.js in PowerShell, then reopen the terminal before installing pnpm.

```powershell
winget install -e --id OpenJS.NodeJS.LTS
```

```bash
npm install -g pnpm
node --version
pnpm --version
```

## First run

Clone the repository or extract the ZIP. From the project folder, run:

```bash
pnpm install
pnpm dev
```

Open [http://localhost:8000](http://localhost:8000). Setup creates the environment file and initializes SQLite with demo accounts, doctors, rooms, schedules, and sample activity. Each fresh checkout creates its own copy. Local changes persist in `server/data/green_hospital.db`.

## Demo sign-in

| Role | Sign-in portal | Username or ID | Email | Password |
| --- | --- | --- | --- | --- |
| Administrator | Doctor & Staff | `admin` | `admin@greenhospital.local` | `abc123` |
| Doctor | Doctor & Staff | `karim` | `karim@gmail.com` | `abc123` |
| Receptionist / staff | Doctor & Staff | `shirin` | `shirin.reception@gmail.com` | `abc123` |
| Patient | Patient | `patient1` | `patient.amin1@gmail.com` | `abc123` |

Use the local demo to try reception-counter payments. Online checkout requires SSLCOMMERZ credentials and a reachable callback URL.

## Reopen or rebuild

Run `pnpm dev` to reopen the project. Source edits reload during development. Press **Ctrl+C** to stop the servers. Run `pnpm install` again after dependency changes.

To check and run a fresh build, stop the development servers first:

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm start
```
