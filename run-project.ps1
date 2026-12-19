[CmdletBinding()]
param(
  [switch]$SkipInstall,
  [switch]$SkipBuild,
  [switch]$NoBrowser,
  [switch]$NoAI,
  [switch]$Offline,
  [switch]$DryRun,
  [switch]$PrepareOllama
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$AppUrl = 'http://localhost:8000'
$Model = 'qwen3:1.7b'
$CacheDirectory = Join-Path $PSScriptRoot 'node_modules/.cache/green-hospital'

function Read-Setting([string]$Name, [string]$Default) {
  $value = [Environment]::GetEnvironmentVariable($Name)
  if ($value) { return $value }
  if (Test-Path -LiteralPath '.env') {
    foreach ($line in (Get-Content -LiteralPath '.env' -Encoding UTF8)) {
      if ($line -match "^\s*$Name\s*=\s*(.*)$") {
        $value = $Matches[1].Trim()
        if ($value -match '^"(.*)"' -or $value -match "^'(.*)'") { return $Matches[1] }
        return ($value -replace '\s*#.*$', '').Trim()
      }
    }
  }
  return $Default
}

function Refresh-Path {
  $paths = @($env:Path, [Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User'))
  $env:Path = (($paths -join ';') -split ';' | Where-Object { $_ } | Select-Object -Unique) -join ';'
}

function Find-Command([string]$Name) {
  $command = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command) { return $command.Source }
}

function Find-Pnpm {
  $command = Find-Command 'pnpm.cmd'
  if ($command) { return $command }
  return Find-Command 'pnpm.exe'
}

function Test-Network([string]$Url) {
  if ($Offline) { return $false }
  try {
    $null = Invoke-WebRequest -Uri $Url -UseBasicParsing -Method Head -TimeoutSec 5
    return $true
  } catch {
    return [bool]$_.Exception.Response
  }
}

function Test-Listening([int]$Port) {
  foreach ($address in @([System.Net.IPAddress]::Loopback, [System.Net.IPAddress]::IPv6Loopback)) {
    $client = [System.Net.Sockets.TcpClient]::new($address.AddressFamily)
    try {
      $connection = $client.ConnectAsync($address, $Port)
      if ($connection.Wait(300) -and $client.Connected) { return $true }
    } catch {} finally { $client.Dispose() }
  }
  return $false
}

function Test-Hospital {
  try {
    $page = Invoke-WebRequest -Uri $AppUrl -UseBasicParsing -TimeoutSec 3
    if ($page.Content -notmatch '<title>Green Hospital') { return $false }
    $health = Invoke-RestMethod -Uri "$AppUrl/api/health" -TimeoutSec 3
    return $health.status -eq 'ok' -and $health.db -eq 'connected'
  } catch { return $false }
}

function Find-Ollama {
  $command = Find-Command 'ollama.exe'
  if ($command) { return $command }
  $defaultPath = Join-Path $env:LOCALAPPDATA 'Programs/Ollama/ollama.exe'
  if (Test-Path -LiteralPath $defaultPath) { return $defaultPath }
}

function Get-OllamaUrl {
  $url = [uri](Read-Setting 'OLLAMA_URL' 'http://127.0.0.1:11434')
  if (-not $url.IsAbsoluteUri -or $url.Scheme -ne 'http' -or $url.Host -notin @('127.0.0.1', 'localhost', '[::1]') -or $url.UserInfo) {
    throw 'OLLAMA_URL must point to Ollama on a local HTTP loopback address.'
  }
  return $url
}

function Get-OllamaTags([uri]$Url) {
  try { return Invoke-RestMethod -Uri ([uri]::new($Url, '/api/tags')) -TimeoutSec 2 } catch { return $null }
}

function Initialize-Ollama {
  $mutex = [Threading.Mutex]::new($false, 'Local\GreenHospitalOllamaSetup')
  $locked = $false
  try {
    try { $locked = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { return }
    $url = Get-OllamaUrl
    $tags = Get-OllamaTags $url
    if ($tags.models.name -contains $Model) { Write-Output "Ollama is ready with $Model."; return }
    $ollama = Find-Ollama
    if (-not $ollama -and -not $tags) {
      $winget = Find-Command 'winget.exe'
      if (-not $winget) { throw 'Windows Package Manager is unavailable. Install Ollama from https://ollama.com/download/windows.' }
      if (-not (Test-Network 'https://ollama.com')) { throw 'Ollama is missing and the installer is unreachable. Run again with internet access.' }
      & $winget install --exact --id Ollama.Ollama --source winget --silent --disable-interactivity --accept-package-agreements --accept-source-agreements
      Refresh-Path
      $ollama = Find-Ollama
      if (-not $ollama) { throw 'Ollama installation did not provide an installed CLI. See the installer output above.' }
      $tags = Get-OllamaTags $url
    }
    $env:OLLAMA_HOST = $url.GetLeftPart([UriPartial]::Authority)
    if (-not $tags -and $ollama) {
      Start-Process -FilePath $ollama -ArgumentList 'serve' -WindowStyle Hidden
      $deadline = (Get-Date).AddSeconds(18)
      do {
        Start-Sleep -Milliseconds 450
        $tags = Get-OllamaTags $url
      } while (-not $tags -and (Get-Date) -lt $deadline)
    }
    if (-not $tags) { throw "Ollama could not start on $url. Check for a port conflict and see the Ollama server log." }
    if ($tags.models.name -contains $Model) { Write-Output "Ollama is ready with $Model."; return }
    Write-Output "Preparing $Model. The hospital can be used while the model downloads."
    if (-not (Test-Network 'https://registry.ollama.ai/v2/')) { throw "$Model is missing. The Ollama registry is unreachable. Run again with internet access." }
    if (-not $ollama) { throw "The Ollama CLI is missing. Install it and run 'ollama pull $Model'." }
    & $ollama pull $Model
    $tags = Get-OllamaTags $url
    if ($LASTEXITCODE -ne 0 -or $tags.models.name -notcontains $Model) { throw "The model download failed. Rerun the launcher to retry $Model." }
    Write-Output "Ollama is ready with $Model."
  } finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
  }
}

function Get-DependencyStamp {
  $manifests = @('package.json', 'client/package.json', 'server/package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc')
  return (($manifests | ForEach-Object { (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash }) -join ':')
}

function Test-Dependencies {
  foreach ($file in @(
    'node_modules/.bin/concurrently.cmd',
    'client/node_modules/.bin/vite.cmd',
    'client/node_modules/.bin/tsc.cmd',
    'server/node_modules/.bin/tsx.cmd',
    'server/node_modules/.bin/prisma.cmd',
    'server/node_modules/.bin/tsc.cmd',
    'server/node_modules/@prisma/client/package.json'
  )) {
    if (-not (Test-Path -LiteralPath $file)) { return $false }
  }
  return $true
}

function Test-ToolVersion([string]$Tool, [int]$Minimum) {
  if (-not $Tool) { return $false }
  try {
    $value = & $Tool --version 2>$null
    return $LASTEXITCODE -eq 0 -and ($value -join "`n") -match '(?m)^v?(\d+)\.' -and [int]$Matches[1] -ge $Minimum
  } catch { return $false }
}

try {
  if ($PrepareOllama) {
    Initialize-Ollama
    exit 0
  }
  Write-Host 'Green Hospital | Windows startup' -ForegroundColor Green
  $BackendPort = 0
  if (-not [int]::TryParse((Read-Setting 'PORT' '5000'), [ref]$BackendPort) -or $BackendPort -lt 1 -or $BackendPort -gt 65535 -or $BackendPort -eq 8000) {
    throw 'Set PORT in .env to a valid backend port other than 8000.'
  }
  $env:PORT = [string]$BackendPort
  Refresh-Path

  $node = Find-Command 'node.exe'
  $pnpm = Find-Pnpm
  $needNode = -not (Test-ToolVersion $node 22)
  $needPnpm = $needNode -or -not (Test-ToolVersion $pnpm 9)
  $stampFile = Join-Path $CacheDirectory 'dependencies'
  $stamp = Get-DependencyStamp
  $installedStamp = if (Test-Path -LiteralPath $stampFile) { (Get-Content -LiteralPath $stampFile -Raw).Trim() } else { '' }
  $needsSync = $stamp -ne $installedStamp -or -not (Test-Dependencies)
  $aiEnabled = -not $NoAI -and (Read-Setting 'OLLAMA_ENABLED' '1') -notin @('0', 'false')

  if ($DryRun) {
    Write-Host "Node installation required: $needNode | pnpm installation required: $needPnpm"
    Write-Host "Dependency sync required: $needsSync | Skip install: $SkipInstall | Offline: $Offline"
    Write-Host "Build enabled: $(-not $SkipBuild) | Prepare Ollama: $aiEnabled"
    Write-Host "Frontend: $AppUrl | API port: $BackendPort | Open browser: $(-not $NoBrowser)"
    exit 0
  }

  $alreadyRunning = (Test-Listening 8000) -and (Test-Hospital)
  if (-not $alreadyRunning -and ((Test-Listening $BackendPort) -or (Test-Listening 8000))) {
    throw "Port 8000 or $BackendPort is already in use. Stop the process using that port and rerun the launcher."
  }

  if (-not $alreadyRunning) {
    if ($needNode) {
      if ($Offline) { throw 'Node.js 22 or later is missing. Connect to the internet and rerun the launcher for first-time setup.' }
      $winget = Find-Command 'winget.exe'
      if (-not $winget -or -not (Test-Network 'https://nodejs.org')) { throw 'Node.js 22 or later is required. Install it from https://nodejs.org, then rerun the launcher.' }
      Write-Host '[Setup] Installing Node.js LTS with Windows Package Manager.'
      & $winget install --exact --id OpenJS.NodeJS.LTS --source winget --silent --disable-interactivity --accept-package-agreements --accept-source-agreements
      Refresh-Path
      $node = Find-Command 'node.exe'
      if (-not (Test-ToolVersion $node 22)) {
        $installedNode = Join-Path $env:ProgramFiles 'nodejs/node.exe'
        if (Test-Path -LiteralPath $installedNode) {
          $node = $installedNode
          $env:Path = (Split-Path -Parent $node) + ';' + $env:Path
        }
      }
      if (-not (Test-ToolVersion $node 22)) { throw 'Node.js installation did not provide a working Node.js 22 or later.' }
      $pnpm = Find-Pnpm
      $needPnpm = -not (Test-ToolVersion $pnpm 9)
    }
    if ($needPnpm) {
      $npm = Find-Command 'npm.cmd'
      if (-not $npm) { throw 'npm is missing. Repair the Node.js installation and retry.' }
      Write-Host '[Setup] Installing pnpm.'
      & $npm install --global pnpm@10 --offline
      if ($LASTEXITCODE -ne 0) {
        if (-not (Test-Network 'https://registry.npmjs.org/pnpm')) { throw 'pnpm is missing from the local cache. Connect to the internet and rerun the launcher.' }
        & $npm install --global pnpm@10 --fetch-retries=1 --fetch-timeout=20000
      }
      Refresh-Path
      $npmPrefix = & $npm prefix --global
      $installedPnpm = Join-Path $npmPrefix 'pnpm.cmd'
      if (Test-Path -LiteralPath $installedPnpm) {
        $env:Path = $npmPrefix + ';' + $env:Path
        $pnpm = $installedPnpm
      } else {
        $pnpm = Find-Pnpm
      }
      if (-not (Test-ToolVersion $pnpm 9)) { throw 'Could not install pnpm. Check the npm output above.' }
    }

    if ($SkipInstall -and -not (Test-Dependencies)) { throw 'Dependencies are missing. Rerun without -SkipInstall.' }
    if ($needsSync -and -not $SkipInstall) {
      Write-Host '[Setup] Checking locked dependencies in the local pnpm store.'
      & $pnpm install --frozen-lockfile --offline
      $dependenciesSynced = $LASTEXITCODE -eq 0
      if (-not $dependenciesSynced -and (Test-Network 'https://registry.npmjs.org/pnpm')) {
        Write-Host '[Setup] Downloading required packages.'
        & $pnpm install --frozen-lockfile --prefer-offline --config.fetch-retries=1 --config.fetch-timeout=20000
        if ($LASTEXITCODE -ne 0) { throw 'Dependency setup failed. Check the package or lockfile error above.' }
        $dependenciesSynced = $true
      }
      if ($dependenciesSynced) {
        $null = New-Item -ItemType Directory -Path $CacheDirectory -Force
        Set-Content -LiteralPath $stampFile -Value $stamp -Encoding ascii
      } elseif (Test-Dependencies) {
        Write-Warning 'Could not sync dependencies offline. Continuing with the installed packages.'
      } else {
        throw 'Required packages are missing from the local cache. Connect to the internet and rerun the launcher.'
      }
    } else {
      Write-Host '[Setup] Using the existing dependencies.'
    }

    if (-not $SkipBuild) {
      Write-Host '[Build] Compiling the API and website.'
      & $pnpm run build
      if ($LASTEXITCODE -ne 0) { throw 'Build failed. Check the compiler output above.' }
    }
  }

  if ($NoAI) { $env:OLLAMA_ENABLED = '0' }
  if ($aiEnabled) {
    try {
      $url = Get-OllamaUrl
      $tags = Get-OllamaTags $url
      if ($tags.models.name -contains $Model) {
        Write-Host "[AI] Ollama is ready with $Model."
      } elseif ($Offline -and ($tags -or -not (Find-Ollama))) {
        Write-Warning "Ollama or $Model is missing. AI setup needs an online run."
      } else {
        $null = New-Item -ItemType Directory -Path $CacheDirectory -Force
        $aiLog = Join-Path $CacheDirectory 'ollama.log'
        $aiError = Join-Path $CacheDirectory 'ollama-error.log'
        $shell = (Get-Process -Id $PID).Path
        $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -PrepareOllama"
        if ($Offline) { $arguments += ' -Offline' }
        # A second launcher can reuse the running helper without replacing its logs.
        try {
          $guard = [IO.File]::Open((Join-Path $CacheDirectory 'ollama-launch.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
          try {
            $pidFile = Join-Path $CacheDirectory 'ollama.pid'
            $helperId = if (Test-Path -LiteralPath $pidFile) { (Get-Content -LiteralPath $pidFile -Raw).Trim() -as [int] }
            if (-not $helperId -or -not (Get-Process -Id $helperId -ErrorAction SilentlyContinue)) {
              $helper = Start-Process -FilePath $shell -ArgumentList $arguments -WindowStyle Hidden -RedirectStandardOutput $aiLog -RedirectStandardError $aiError -PassThru
              Set-Content -LiteralPath $pidFile -Value $helper.Id -Encoding ascii
            }
          } finally { $guard.Dispose() }
        } catch [IO.IOException] {}
        Write-Host "[AI] Ollama setup is running in the background. Logs: $CacheDirectory"
      }
    } catch { Write-Warning "AI setup could not start: $($_.Exception.Message)" }
  }

  if ($alreadyRunning) {
    Write-Host "[Run] Green Hospital is already ready at $AppUrl."
    if (-not $NoBrowser) { Start-Process $AppUrl }
    exit 0
  }

  $browserJob = $null
  if (-not $NoBrowser) {
    $browserJob = Start-Job -ArgumentList $AppUrl, $BackendPort -ScriptBlock {
      param($url, $port)
      $deadline = (Get-Date).AddSeconds(75)
      do {
        try {
          $null = Invoke-RestMethod "http://127.0.0.1:${port}/health" -TimeoutSec 2
          $health = Invoke-RestMethod "$url/api/health" -TimeoutSec 2
          $page = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 2
          if ($health.status -eq 'ok' -and $health.db -eq 'connected' -and $page.Content -match '<title>Green Hospital') { Start-Process $url; return }
        } catch {}
        Start-Sleep -Milliseconds 650
      } while ((Get-Date) -lt $deadline)
    }
  }
  Write-Host "[Run] $AppUrl | Press Ctrl+C to stop the hospital servers." -ForegroundColor Green
  try {
    $entryPoint = if ($SkipBuild) { 'dev' } else { 'start' }
    & $pnpm run $entryPoint
    exit $LASTEXITCODE
  } finally {
    if ($browserJob) { Remove-Job -Job $browserJob -Force -ErrorAction SilentlyContinue }
  }
} catch {
  [Console]::Error.WriteLine("[ERROR] $($_.Exception.Message)")
  exit 1
}
