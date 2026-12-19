# Green Hospital

Hospital appointment, scheduling, payment, and patient support system. Built with React, Express, Prisma, and SQLite.

## Run on Windows

Double-click `run-project.bat`. It checks Node.js 22+, pnpm 9+, and project dependencies, then builds the app and opens [localhost:8000](http://localhost:8000). Press **Ctrl+C** to stop it.

Online, the launcher installs missing tools and prepares Ollama with `qwen3:1.7b` in the background. Offline, it skips downloads and builds if the required dependencies are installed or cached. AI works offline when Ollama and the model are already installed. The hospital can run without AI.

`-Offline` forces offline mode. `-NoAI` disables AI. `-NoBrowser` skips opening the browser.

## Green Hospital AI

The launcher sets up AI automatically. For manual setup, [install Ollama for Windows](https://ollama.com/download/windows), open Ollama, and run:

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

## Development

Run `pnpm install --frozen-lockfile` and `pnpm dev` for live reload. Check changes with `pnpm typecheck`, `pnpm test`, and `pnpm build`. The default local database is `server/data/green_hospital.db`.
