# Green Hospital

Hospital appointment, scheduling, payment, and patient support system. Built with React, Express, Prisma, and SQLite.

## Run on Windows

Double-click `run-project.bat`. It reuses installed tools and cached packages, downloads anything missing when online, then builds the app and opens [localhost:8000](http://localhost:8000). Press **Ctrl+C** to stop it.

Before building, the launcher starts Ollama and prepares Qwen3 1.7B. It downloads Ollama or the model only when missing. If AI setup fails, the website still starts.

Offline startup uses installed or cached dependencies. Run it online once if required project packages are missing.

The repository includes the settings for SSLCommerz sandbox checkout and the seed data for a fresh SQLite database. Online checkout needs internet access. Reception payments can be recorded offline.

`-Offline` forces offline mode. `-NoAI` disables AI. `-NoBrowser` skips opening the browser.

## Green Hospital AI

For manual setup, [install Ollama for Windows](https://ollama.com/download/windows), open Ollama, and run the following command.

```powershell
ollama pull qwen3:1.7b
```

Open **Green Hospital AI** to ask about doctors, fees, services, or available appointments in English or Bangla. Signed-in patients can also check their own bookings. The chat stays in the current tab across refreshes. Use the trash icon to clear it.

## Demo accounts

Use the password `abc123` for the seeded demo accounts.

| Portal | Role | Username |
| --- | --- | --- |
| Doctor & Staff | Administrator | `admin` |
| Doctor & Staff | Doctor | `karim` |
| Doctor & Staff | Receptionist | `shirin` |
| Patient | Patient | `patient1` |

Fresh demo data includes Limited sessions for Karim Hassan (Monday, 30 patients at 5 minutes each) and Kamrul Hasan (Tuesday, 24 patients at 10 minutes each). Other periods use Unlimited booking.

## Development

Run `pnpm install --frozen-lockfile` and `pnpm dev` for live reload. Check changes with `pnpm typecheck`, `pnpm test`, and `pnpm build`. The default local database is `server/data/green_hospital.db`.
