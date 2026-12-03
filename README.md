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

Install Node.js 22 LTS using Windows Package Manager:

```powershell
winget install -e --id OpenJS.NodeJS.LTS
```

Reopen your terminal and install pnpm globally:

```powershell
npm install -g pnpm
```

Verify the installed Node.js version:

```powershell
node -v
```

Verify the installed pnpm version:

```powershell
pnpm -v
```

## First Time Project Run

Install all dependencies, create `.env`, generate Prisma Client, and initialize the local SQLite database:

```powershell
pnpm install
```

Start both the backend API server and the frontend development server:

```powershell
pnpm dev
```

Open the application in your browser: [http://localhost:8000](http://localhost:8000)

## Reopen the Project

Start the backend API and frontend development servers (existing database records are preserved):

```powershell
pnpm dev
```

Open the application in your browser: [http://localhost:8000](http://localhost:8000)

## Rebuild the Project

Stop any running server with `Ctrl + C`, then sync dependencies and database setup:

```powershell
pnpm install
```

Compile the production builds for both the server and client:

```powershell
pnpm build
```

Start the servers again after rebuilding:

```powershell
pnpm dev
```

Open the application in your browser: [http://localhost:8000](http://localhost:8000)
