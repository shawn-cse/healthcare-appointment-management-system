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

## Run on Windows

Double-click `run-project.bat` from the project folder. The launcher checks for Node.js 22 or later and pnpm 9 or later, installs missing tools with Windows Package Manager or npm, and installs the locked project dependencies. It prepares Prisma and SQLite, builds the app, starts the API and website, and opens the home page after both respond. The website is at [localhost:8000](http://localhost:8000). Keep the launcher window open and press **Ctrl+C** to stop the hospital servers.

On later runs, the launcher checks the package manifests and lockfile for changes. It uses locally installed dependencies when they match, and tries the local pnpm store first when a sync is needed. It downloads missing packages when the registry is reachable. An offline run can build and start with the required dependencies present or cached. A setup or port error appears in the launcher window. SQLite data remains in the configured `DATABASE_URL`, which defaults to `server/data/green_hospital.db`.

The launcher also checks for Ollama and prepares **Qwen3 1.7B** in the background. An installed copy is reused automatically. The initial model download needs internet access and about 1.4 GB of storage in addition to the Ollama installation. The hospital can start while AI is being installed or is unavailable. Ollama setup output is in `node_modules/.cache/green-hospital/ollama.log` and `ollama-error.log` in the same directory. [Ollama for Windows](https://docs.ollama.com/windows) · [Qwen3 1.7B model](https://ollama.com/library/qwen3:1.7b)

| Launcher option | Behavior |
| --- | --- |
| `-Offline` | Use installed or cached packages and an already downloaded model. |
| `-NoBrowser` | Start without opening the default browser. |
| `-NoAI` | Disable the assistant for this launch. |
| `-SkipBuild` | Start the development servers with live reload. |
| `-DryRun` | Show the setup decisions without installing or starting anything. |

For manual development, install Node.js and pnpm, then run:

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

To prepare AI manually, install Ollama, start it from the Start menu or run `ollama serve` in a separate terminal, then run `ollama pull qwen3:1.7b`. The API defaults to `http://127.0.0.1:11434`. If you change the local Ollama port, set `OLLAMA_URL` in `.env` and restart Green Hospital. Set `OLLAMA_ENABLED=0` to disable the API integration. [Ollama chat API](https://docs.ollama.com/api/chat)

## Patient Assistant

Open **Ask Green Hospital** on the public site or in the patient portal. Guests can search public hospital information, doctors and their fees, specialties, and appointment availability. Patients can check their own appointments, payment and refund status, and support tickets. To reserve a visit in chat, choose a session and review the visit type, fee, and payment method, then confirm. Patients can also submit a cancellation or reschedule request for staff review from chat. Online payment continues through the existing appointment screen.

The assistant accepts English and Bangla questions and uses recent turns for follow-ups. Ollama interprets the question locally. The server validates the selected lookup and builds the answer from public hospital information or current, authorized SQLite records. Booking uses the existing appointment rules. The chat has no access to staff-only records and provides no medical diagnoses or prescriptions. When the local model is unavailable, the chat offers a contact link and the rest of the website works as usual.

## Checks

```powershell
pnpm typecheck
pnpm test
pnpm build
```

The automated suite uses an isolated test database and stubs Ollama for authorization and booking tests. You can also test the real model by asking the public chat for the hotline, a specialist, and their next available consultation, then repeating a query in Bangla or signing in as a patient to test a booking review.
