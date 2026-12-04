<#
.SYNOPSIS
  Green Hospital — One-Click Setup, Build & Run Script
.DESCRIPTION
  Automatically checks and installs prerequisites (Node.js 22 LTS & pnpm),
  installs dependencies & initializes the database, builds the project,
  and starts both the backend API (port 5000) and frontend (port 8000).
#>

param(
  [switch]$SkipBuild,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Continue'
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

function Write-Banner {
  Write-Host ""
  Write-Host "============================================================" -ForegroundColor DarkGreen
  Write-Host "   Green Hospital - Automatic Setup, Build & Run" -ForegroundColor Green
  Write-Host "============================================================" -ForegroundColor DarkGreen
  Write-Host ""
}

function Write-Step([string]$Step, [string]$Message) {
  Write-Host "[$Step] $Message" -ForegroundColor Cyan
}

function Write-Ok([string]$Message) {
  Write-Host "  [OK] $Message" -ForegroundColor Green
}

function Write-Warn([string]$Message) {
  Write-Host "  [!] $Message" -ForegroundColor Yellow
}

function Write-Fail([string]$Message) {
  Write-Host "  [ERROR] $Message" -ForegroundColor Red
}

function Refresh-SessionPath {
  $machinePath = [System.Environment]::GetEnvironmentVariable('Path', 'Machine')
  $userPath = [System.Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = @($machinePath, $userPath) -join ';'
}

function Invoke-WithRetry {
  param(
    [Parameter(Mandatory = $true)][string]$Label,
    [Parameter(Mandatory = $true)][scriptblock]$Action,
    [int]$MaxAttempts = 2,
    [int]$DelaySeconds = 3
  )

  for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
    try {
      $global:LASTEXITCODE = 0
      & $Action
      if ($LASTEXITCODE -eq 0 -or $null -eq $LASTEXITCODE) {
        return $true
      }
      Write-Warn "$Label did not succeed (attempt $attempt of $MaxAttempts, exit code $LASTEXITCODE)."
    } catch {
      Write-Warn "$Label encountered an issue (attempt $attempt of $MaxAttempts): $($_.Exception.Message)"
    }

    if ($attempt -lt $MaxAttempts) {
      Write-Host "  Retrying in $DelaySeconds seconds..." -ForegroundColor DarkGray
      Start-Sleep -Seconds $DelaySeconds
      Refresh-SessionPath
    }
  }
  return $false
}

function Get-NodeMajorVersion {
  try {
    $ver = (& node -v 2>$null)
    if ($LASTEXITCODE -eq 0 -and $ver -match '^v(\d+)\.') {
      return [int]$Matches[1]
    }
  } catch {}
  return 0
}

function Test-CommandExists([string]$Name) {
  return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Test-PortInUse([int]$Port) {
  try {
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    return [bool]$conn
  } catch {
    return $false
  }
}

Write-Banner

# ------------------------------------------------------------------
# Step 1: Prerequisites (Node.js 22 LTS + pnpm)
# ------------------------------------------------------------------
Write-Step "1/4" "Checking prerequisites (Node.js 22+ and pnpm)..."

$nodeMajor = Get-NodeMajorVersion
if ($nodeMajor -lt 22) {
  if ($nodeMajor -gt 0) {
    Write-Warn "Node.js v$nodeMajor detected; Node.js 22 LTS is recommended."
  } else {
    Write-Warn "Node.js is not installed."
  }

  if (Test-CommandExists "winget") {
    Write-Host "  Installing Node.js 22 LTS via winget..." -ForegroundColor Gray
    $installedNode = Invoke-WithRetry -Label "Node.js installation" -MaxAttempts 2 -Action {
      winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    }
    Refresh-SessionPath
    $nodeMajor = Get-NodeMajorVersion
    if (-not $installedNode -or $nodeMajor -lt 22) {
      Write-Fail "Could not verify Node.js 22 LTS automatically. Please install Node.js 22 LTS from https://nodejs.org and re-run this script."
      Read-Host "Press Enter to exit"
      exit 1
    }
  } else {
    Write-Fail "winget is not available on this system. Please install Node.js 22 LTS from https://nodejs.org and re-run this script."
    Read-Host "Press Enter to exit"
    exit 1
  }
}
Write-Ok "Node.js $(node -v) ready."

if (-not (Test-CommandExists "pnpm")) {
  Write-Warn "pnpm is not installed. Installing pnpm globally..."
  $installedPnpm = Invoke-WithRetry -Label "pnpm installation" -MaxAttempts 2 -Action {
    npm install -g pnpm
  }
  Refresh-SessionPath
  if (-not $installedPnpm -or -not (Test-CommandExists "pnpm")) {
    Write-Warn "Trying corepack fallback for pnpm..."
    $null = Invoke-WithRetry -Label "corepack pnpm setup" -MaxAttempts 1 -Action {
      corepack enable
      corepack prepare pnpm@latest --activate
    }
    Refresh-SessionPath
  }
  if (-not (Test-CommandExists "pnpm")) {
    Write-Fail "Could not install pnpm automatically. Check your internet connection or run 'npm install -g pnpm' and retry."
    Read-Host "Press Enter to exit"
    exit 1
  }
}
Write-Ok "pnpm $(pnpm -v) ready."

# ------------------------------------------------------------------
# Step 2: Install Dependencies & Initialize Database
# ------------------------------------------------------------------
Write-Step "2/4" "Installing dependencies and setting up database..."
$installOk = Invoke-WithRetry -Label "Dependency & database setup (pnpm install)" -MaxAttempts 2 -DelaySeconds 4 -Action {
  pnpm install
}
if (-not $installOk) {
  Write-Fail "Dependency installation failed after retrying. Check your internet connection and re-run this script."
  Read-Host "Press Enter to exit"
  exit 1
}
Write-Ok "Dependencies and local SQLite database are ready."

# ------------------------------------------------------------------
# Step 3: Build Project
# ------------------------------------------------------------------
if (-not $SkipBuild) {
  Write-Step "3/4" "Building server and client..."
  $buildOk = Invoke-WithRetry -Label "Project build (pnpm build)" -MaxAttempts 2 -DelaySeconds 3 -Action {
    pnpm build
  }
  if (-not $buildOk) {
    Write-Warn "Build reported an issue; re-checking workspace setup and retrying..."
    $null = Invoke-WithRetry -Label "Workspace setup" -MaxAttempts 1 -Action {
      node scripts/setup.mjs
    }
    $buildOk = Invoke-WithRetry -Label "Project build retry" -MaxAttempts 1 -Action {
      pnpm build
    }
    if (-not $buildOk) {
      Write-Fail "Build failed. Please review the messages above."
      Read-Host "Press Enter to exit"
      exit 1
    }
  }
  Write-Ok "Build completed cleanly."
} else {
  Write-Step "3/4" "Skipping build (-SkipBuild specified)."
}

# ------------------------------------------------------------------
# Step 4: Start Project
# ------------------------------------------------------------------
Write-Step "4/4" "Starting Green Hospital (API: http://localhost:5000 | Web: http://localhost:8000)..."

if (Test-PortInUse 5000) {
  Write-Warn "Port 5000 is already in use. If an old Green Hospital server is running, stop it first (Ctrl+C in its window)."
}
if (Test-PortInUse 8000) {
  Write-Warn "Port 8000 is already in use. Vite may use the next available port (e.g. 8001)."
}

if (-not $NoBrowser) {
  Start-Job -ScriptBlock {
    for ($i = 0; $i -lt 30; $i++) {
      Start-Sleep -Seconds 1
      try {
        $resp = Invoke-WebRequest -Uri "http://localhost:8000" -UseBasicParsing -TimeoutSec 2 -ErrorAction SilentlyContinue
        if ($resp.StatusCode -ge 200) {
          Start-Process "http://localhost:8000"
          break
        }
      } catch {}
    }
  } | Out-Null
}

Write-Host ""
Write-Host "  Application URL: http://localhost:8000" -ForegroundColor Green
Write-Host "  Press Ctrl+C to stop the servers." -ForegroundColor DarkGray
Write-Host ""

try {
  pnpm dev
} catch {
  Write-Fail "Server stopped unexpectedly: $($_.Exception.Message)"
  Read-Host "Press Enter to exit"
  exit 1
}
