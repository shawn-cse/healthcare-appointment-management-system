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

- Web UI: `http://localhost:8000` (`Green_Hospital`)
- API Health: `http://localhost:8000/health` (`Green_Hospital_API`)
