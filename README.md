# Green Hospital — Clinical Appointment & Management System

Green Hospital is a self-hosted, web-based hospital appointment and management platform built with **TypeScript, React, Vite, Express, Prisma, and SQLite**. It supports specialist consultations, chamber and room scheduling, front desk booking, cash and online SSLCommerz payments, refunds, complaints and support, audit logs, and patient portal workflows without Docker, WSL, or external database setup.

## Demo Credentials

| Role | Username | Email | Password | Access |
| :--- | :--- | :--- | :--- | :--- |
| Admin | `admin` | `admin@greenhospital.local` | `abc123` | Full dashboard access |
| Doctor | `karim` | `karim@gmail.com` | `abc123` | Schedule & consultation workspace |
| Receptionist | `shirin` | `shirin.reception@gmail.com` | `abc123` | Front desk booking & check-in |
| Patient | `patient1` | `patient.amin1@gmail.com` | `abc123` | Patient portal & booking |

## Prerequisites

- **Node.js 22 LTS** (`>=22.0.0`)
- **pnpm** (`>=9.0.0`)

*(No Docker, WSL, or separate PostgreSQL installation required. Works natively on Windows without administrator privileges.)*

## Quick Start

Install dependencies (automatically configures `.env`, generates the Prisma Client, creates the persistent SQLite database at `server/data/green_hospital.db`, and seeds starter accounts when the database is empty):

```bash
pnpm install
```

Start the Express API and Vite frontend together:

```bash
pnpm dev
```

Open `http://localhost:8000` in your browser.

> Existing database records in `server/data/green_hospital.db` are preserved across restarts and subsequent `pnpm install` / `pnpm dev` runs.

## Essential Links

- **Web UI:** `http://localhost:8000`
- **API Server:** `http://localhost:5000`
- **Health Check:** `http://localhost:8000/health` (or `http://localhost:5000/health`) — returns `{"status":"ok","db":"connected"}`

## Useful Commands

- **Run Integration Tests:** `pnpm test`
- **Typecheck (API + Web):** `pnpm typecheck`
- **Production Build:** `pnpm build`
- **Close / Stop Servers:** Press `Ctrl + C` in the terminal
