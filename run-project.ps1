<#
.SYNOPSIS
  Automates prerequisite checks, dependency installation, build, and dev server startup.
.DESCRIPTION
  Reads project metadata from package.json and runtime configuration from .env,
  verifies/installs Node.js and pnpm, runs pnpm install and pnpm build (with retry),
  checks for port conflicts, starts pnpm dev, and opens the frontend URL once ready.
#>

[CmdletBinding()]
param(
  [switch]$SkipInstall,
  [switch]$SkipBuild,
  [switch]$NoBrowser,
  [switch]$DryRun
)

$ErrorActionPreference = 'Continue'
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

function Write-Banner([string]$ProjectName) {
  Write-Host ""
  Write-Host "============================================================" -ForegroundColor DarkGreen
  Write-Host "   $ProjectName - Setup, Build & Run" -ForegroundColor Green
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

function Write-Dry([string]$Message) {
  Write-Host "  [DRY RUN] $Message" -ForegroundColor Magenta
}

function Refresh-SessionPath {
  $machinePath = [System.Environment]::GetEnvironmentVariable('Path', 'Machine')
  $userPath = [System.Environment]::GetEnvironmentVariable('Path', 'User')
  $combined = @($machinePath, $userPath, $env:Path) -join ';'
  $seen = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
  $unique = foreach ($entry in ($combined -split ';')) {
    $trimmed = $entry.Trim()
    if ($trimmed -and $seen.Add($trimmed)) { $trimmed }
  }
  $env:Path = $unique -join ';'
}

function Test-CommandExists([string]$Name) {
  return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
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
      # Do not retry on Ctrl+C / user interrupt
      if ($LASTEXITCODE -eq -1073741510 -or $LASTEXITCODE -eq 130) {
        return $false
      }
      Write-Warn "$Label failed (attempt $attempt of $MaxAttempts, exit code $LASTEXITCODE)."
    } catch {
      Write-Warn "$Label encountered an error (attempt $attempt of $MaxAttempts): $($_.Exception.Message)"
    }

    if ($attempt -lt $MaxAttempts) {
      Write-Host "  Retrying in $DelaySeconds seconds..." -ForegroundColor DarkGray
      Start-Sleep -Seconds $DelaySeconds
      Refresh-SessionPath
    }
  }
  return $false
}

function Read-DotEnv([string]$Path) {
  $vars = @{}
  if (-not (Test-Path -LiteralPath $Path)) {
    return $vars
  }

  foreach ($rawLine in (Get-Content -LiteralPath $Path -Encoding UTF8)) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith('#')) { continue }
    $eqIndex = $line.IndexOf('=')
    if ($eqIndex -lt 1) { continue }

    $key = $line.Substring(0, $eqIndex).Trim()
    $val = $line.Substring($eqIndex + 1).Trim()
    if (
      ($val.StartsWith('"') -and $val.EndsWith('"') -and $val.Length -ge 2) -or
      ($val.StartsWith("'") -and $val.EndsWith("'") -and $val.Length -ge 2)
    ) {
      $val = $val.Substring(1, $val.Length - 2)
    }
    $vars[$key] = $val
  }
  return $vars
}

function Get-NodeVersion {
  if (-not (Test-CommandExists 'node')) { return $null }
  try {
    $raw = (& node -v 2>$null)
    if ($LASTEXITCODE -eq 0 -and $raw -match '^v?(\d+)\.(\d+)\.(\d+)') {
      return [version]::new([int]$Matches[1], [int]$Matches[2], [int]$Matches[3])
    }
  } catch {}
  return $null
}

function Test-NodeVersionSatisfies([version]$Current, [string]$Spec) {
  if ($null -eq $Current) { return $false }
  if ([string]::IsNullOrWhiteSpace($Spec)) { return $true }

  if ($Spec -match '(\d+)(?:\.(\d+))?(?:\.(\d+))?') {
    $reqMajor = [int]$Matches[1]
    $reqMinor = if ($Matches[2]) { [int]$Matches[2] } else { 0 }
    $reqPatch = if ($Matches[3]) { [int]$Matches[3] } else { 0 }
    $minVer = [version]::new($reqMajor, $reqMinor, $reqPatch)

    if ($Spec.Trim().StartsWith('^')) {
      return ($Current.Major -eq $minVer.Major -and $Current -ge $minVer)
    }
    return ($Current -ge $minVer)
  }
  return $true
}

function Test-PortInUse([int]$Port) {
  try {
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if ($conn) { return $true }
  } catch {}

  try {
    $client = [System.Net.Sockets.TcpClient]::new()
    $async = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    $connected = $async.AsyncWaitHandle.WaitOne(200, $false)
    if ($connected -and $client.Connected) {
      $client.EndConnect($async)
      $client.Close()
      return $true
    }
    $client.Close()
  } catch {}
  return $false
}

# ------------------------------------------------------------------
# Load package.json & .env configuration
# ------------------------------------------------------------------
$pkgPath = Join-Path $RootDir 'package.json'
if (-not (Test-Path -LiteralPath $pkgPath)) {
  Write-Fail "package.json not found in $RootDir"
  exit 1
}

try {
  $pkg = Get-Content -LiteralPath $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
} catch {
  Write-Fail "Failed to parse package.json: $($_.Exception.Message)"
  exit 1
}

$ProjectName = if ($pkg.name) { [string]$pkg.name } else { Split-Path -Leaf $RootDir }
$Scripts = $pkg.scripts
$NodeEngineSpec = if ($pkg.engines -and $pkg.engines.node) { [string]$pkg.engines.node } else { '>=22.0.0' }
$HasBuildScript = $null -ne $Scripts -and ($null -ne $Scripts.PSObject.Properties['build']) -and -not [string]::IsNullOrWhiteSpace([string]$Scripts.build)

$envVars = Read-DotEnv (Join-Path $RootDir '.env')

$BackendPort = 5000
if ($envVars.ContainsKey('PORT') -and ($envVars['PORT'] -as [int])) {
  $BackendPort = [int]$envVars['PORT']
}

$FrontendUrl = 'http://localhost:8000'
if ($envVars.ContainsKey('CORS_ORIGIN') -and -not [string]::IsNullOrWhiteSpace($envVars['CORS_ORIGIN'])) {
  $firstOrigin = ($envVars['CORS_ORIGIN'] -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -First 1
  if ($firstOrigin) { $FrontendUrl = $firstOrigin }
} elseif ($envVars.ContainsKey('PUBLIC_BASE_URL') -and -not [string]::IsNullOrWhiteSpace($envVars['PUBLIC_BASE_URL'])) {
  $FrontendUrl = $envVars['PUBLIC_BASE_URL'].Trim()
} elseif ($envVars.ContainsKey('FRONTEND_URL') -and -not [string]::IsNullOrWhiteSpace($envVars['FRONTEND_URL'])) {
  $FrontendUrl = $envVars['FRONTEND_URL'].Trim()
}

$FrontendHost = 'localhost'
$FrontendPort = 8000
try {
  $parsedUri = [System.Uri]$FrontendUrl
  if ($parsedUri.Host) { $FrontendHost = $parsedUri.Host }
  if ($parsedUri.Port -gt 0) { $FrontendPort = $parsedUri.Port }
} catch {}

Write-Banner $ProjectName

# ------------------------------------------------------------------
# Step 1: Prerequisites (Node.js & pnpm)
# ------------------------------------------------------------------
Write-Step "1/4" "Checking prerequisites (Node.js $NodeEngineSpec and pnpm)..."

$nodeVersion = Get-NodeVersion
if (-not (Test-NodeVersionSatisfies -Current $nodeVersion -Spec $NodeEngineSpec)) {
  if ($nodeVersion) {
    Write-Warn "Node.js v$nodeVersion does not satisfy engines.node ($NodeEngineSpec)."
  } else {
    Write-Warn "Node.js is not installed."
  }

  if ($DryRun) {
    Write-Dry "Would install/update Node.js LTS via winget (OpenJS.NodeJS.LTS)."
  } else {
    if (-not (Test-CommandExists 'winget')) {
      Write-Fail "winget is not available. Please install Node.js ($NodeEngineSpec) from https://nodejs.org and retry."
      exit 1
    }

    Write-Host "  Installing/updating Node.js LTS via winget..." -ForegroundColor Gray
    $nodeInstalled = Invoke-WithRetry -Label "Node.js installation" -MaxAttempts 2 -Action {
      winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    }
    Refresh-SessionPath
    $nodeVersion = Get-NodeVersion
    if (-not $nodeInstalled -or -not (Test-NodeVersionSatisfies -Current $nodeVersion -Spec $NodeEngineSpec)) {
      Write-Fail "Could not verify Node.js ($NodeEngineSpec) after winget install."
      exit 1
    }
    Write-Ok "Node.js v$nodeVersion ready."
  }
} else {
  Write-Ok "Node.js v$nodeVersion ready."
}

if (-not (Test-CommandExists 'pnpm')) {
  Write-Warn "pnpm is not installed."
  if ($DryRun) {
    Write-Dry "Would enable pnpm via corepack or install via 'npm install -g pnpm'."
  } else {
    $pnpmOk = $false
    if (Test-CommandExists 'corepack') {
      Write-Host "  Enabling pnpm via corepack..." -ForegroundColor Gray
      $pnpmOk = Invoke-WithRetry -Label "corepack pnpm setup" -MaxAttempts 2 -Action {
        corepack enable
        corepack prepare pnpm@latest --activate
      }
      Refresh-SessionPath
    }

    if (-not $pnpmOk -or -not (Test-CommandExists 'pnpm')) {
      Write-Warn "Installing pnpm globally via npm..."
      $pnpmOk = Invoke-WithRetry -Label "pnpm npm installation" -MaxAttempts 2 -Action {
        npm install -g pnpm
      }
      Refresh-SessionPath
    }

    if (-not $pnpmOk -or -not (Test-CommandExists 'pnpm')) {
      Write-Fail "Could not install pnpm automatically. Run 'npm install -g pnpm' and retry."
      exit 1
    }
    Write-Ok "pnpm $(pnpm -v) ready."
  }
} else {
  Write-Ok "pnpm $(pnpm -v) ready."
}

# ------------------------------------------------------------------
# Step 2: Install Dependencies
# ------------------------------------------------------------------
if ($SkipInstall) {
  Write-Step "2/4" "Skipping dependency installation (-SkipInstall)."
} elseif ($DryRun) {
  Write-Step "2/4" "Installing dependencies..."
  Write-Dry "Would run: pnpm install"
} else {
  Write-Step "2/4" "Installing dependencies..."
  $installOk = Invoke-WithRetry -Label "pnpm install" -MaxAttempts 2 -DelaySeconds 3 -Action {
    pnpm install
  }
  if (-not $installOk) {
    Write-Fail "pnpm install failed after retry."
    exit 1
  }
  Write-Ok "Dependencies installed."
}

# ------------------------------------------------------------------
# Step 3: Build Project
# ------------------------------------------------------------------
if ($SkipBuild) {
  Write-Step "3/4" "Skipping build (-SkipBuild)."
} elseif (-not $HasBuildScript) {
  Write-Step "3/4" "No 'build' script found in package.json; skipping build."
} elseif ($DryRun) {
  Write-Step "3/4" "Building project..."
  Write-Dry "Would run: pnpm build"
} else {
  Write-Step "3/4" "Building project..."
  $buildOk = Invoke-WithRetry -Label "pnpm build" -MaxAttempts 2 -DelaySeconds 3 -Action {
    pnpm build
  }
  if (-not $buildOk) {
    Write-Fail "pnpm build failed after retry."
    exit 1
  }
  Write-Ok "Build completed."
}

# ------------------------------------------------------------------
# Step 4: Start Dev Server & Open Browser
# ------------------------------------------------------------------
Write-Step "4/4" "Starting $ProjectName (API port: $BackendPort | Web: $FrontendUrl)..."

if (Test-PortInUse $BackendPort) {
  Write-Warn "Backend port $BackendPort is already in use."
}
if (Test-PortInUse $FrontendPort) {
  Write-Warn "Frontend port $FrontendPort is already in use."
}

if ($DryRun) {
  if (-not $NoBrowser) {
    Write-Dry "Would poll ${FrontendHost}:${FrontendPort} (timeout 60s) and open $FrontendUrl in default browser."
  }
  Write-Dry "Would run: pnpm dev"
  Write-Ok "Dry run completed."
  exit 0
}

$browserJob = $null
if (-not $NoBrowser) {
  $browserJob = Start-Job -ScriptBlock {
    param([string]$TargetHost, [int]$TargetPort, [string]$Url, [int]$TimeoutSeconds)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
      $client = $null
      try {
        $client = [System.Net.Sockets.TcpClient]::new()
        $async = $client.BeginConnect($TargetHost, $TargetPort, $null, $null)
        if ($async.AsyncWaitHandle.WaitOne(500, $false) -and $client.Connected) {
          $client.EndConnect($async)
          Start-Process $Url
          break
        }
      } catch {} finally {
        if ($client) { $client.Dispose() }
      }
      Start-Sleep -Milliseconds 500
    }
  } -ArgumentList $FrontendHost, $FrontendPort, $FrontendUrl, 60
}

Write-Host ""
Write-Host "  Application URL: $FrontendUrl" -ForegroundColor Green
Write-Host "  Press Ctrl+C to stop the servers." -ForegroundColor DarkGray
Write-Host ""

$devExitCode = 0
try {
  $devOk = Invoke-WithRetry -Label "pnpm dev" -MaxAttempts 2 -DelaySeconds 2 -Action {
    pnpm dev
  }
  if (-not $devOk) {
    if ($LASTEXITCODE -eq -1073741510 -or $LASTEXITCODE -eq 130) {
      $devExitCode = $LASTEXITCODE
    } else {
      Write-Fail "Dev server exited with code $LASTEXITCODE."
      $devExitCode = if ($LASTEXITCODE -ne 0) { $LASTEXITCODE } else { 1 }
    }
  }
} finally {
  if ($browserJob) {
    Stop-Job -Job $browserJob -ErrorAction SilentlyContinue
    Remove-Job -Job $browserJob -Force -ErrorAction SilentlyContinue
  }
}

exit $devExitCode
