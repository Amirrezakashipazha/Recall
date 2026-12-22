# Builds an Android APK in Docker (no EAS, no rate limit) and copies it out to
# .\build-output\
#
# Usage:
#   pnpm apk                         preview-style APK, debug signed
#   pnpm apk:dev                     development client APK, loads JS from pnpm start
#   pnpm apk:prod                    production APK: ABIs from APK_ABIS (default all), release signed,
#                                    next version code picked automatically
#   pnpm apk:prod -VersionCode 25    same, with a version code you choose
#   pnpm aab:prod                    release signed Android App Bundle (.aab) for Google Play
#
# Every build but -Production comes with the monthly plan already active, so
# online Gemini analysis works on a sideloaded APK without buying anything:
#   pnpm apk -ForcePlan sixMonths    the six-month plan instead
#   pnpm apk -ForcePlan none         a free user, to see the free app
#
#   pnpm apk -FixDocker              unwedge Docker Desktop first, then build
#
# Every build gets the next version code, and its file name ends with it, e.g.
# app-production-arm64-v8a-v21.apk. Older APKs are kept.
#
# -Production signs with the key named in credentials.json. Both are local and
# ignored by git: back them up, updates must be signed with the same key.
# The last version code used is kept in android-version-code.txt.

param(
    [switch]$Production,
    [switch]$Dev,
    [switch]$Aab,
    [int]$VersionCode,
    [ValidateSet("monthly", "sixMonths", "none")]
    [string]$ForcePlan,
    [switch]$FixDocker
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Reads one setting from the environment, falling back to .env. Settings the
# script itself has to act on are read here, before the container exists.
function Get-Setting([string]$name) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { return $value }
    if (-not (Test-Path ".env")) { return $null }
    $line = Get-Content ".env" | Where-Object { $_ -match "^\s*$name\s*=" } | Select-Object -First 1
    if (-not $line) { return $null }
    $value = ($line -split "=", 2)[1].Trim().Trim('"').Trim("'")
    if ($value) { return $value } else { return $null }
}

# --- Docker engine ------------------------------------------------------------

# Runs something that is allowed to hang, and gives up on it.
#
# `wsl.exe` is the whole reason this exists. Once the VM behind Docker Desktop
# wedges, `wsl --shutdown` and even `wsl --list` block forever instead of
# failing, and a build script that inherits that hang is worse than one that
# fails: there is nothing on screen and Ctrl-C does not always take.
function Invoke-Capped([scriptblock]$Script, [int]$Seconds) {
    $job = Start-Job $Script
    if (Wait-Job $job -Timeout $Seconds) {
        $out = Receive-Job $job -ErrorAction SilentlyContinue | Out-String
        Remove-Job $job -Force
        return @{ TimedOut = $false; Output = $out }
    }
    Stop-Job $job
    Remove-Job $job -Force
    return @{ TimedOut = $true; Output = "" }
}

function Test-DockerEngine {
    $ErrorActionPreference = "Continue"
    $probe = docker.exe version --format "{{.Server.Version}}" 2>&1 | Out-String
    $ready = $LASTEXITCODE -eq 0
    $ErrorActionPreference = "Stop"
    return @{ Ready = $ready; Output = $probe }
}

function Test-Elevated {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    return (New-Object Security.Principal.WindowsPrincipal $identity).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Restarts WSLService, asking for elevation when this shell has none.
#
# The elevated half writes its result to a file rather than returning it: an
# exit code from a RunAs process says whether PowerShell started, not whether
# the service came back.
function Restart-WslService {
    if (Test-Elevated) {
        try { Restart-Service WSLService -Force -ErrorAction Stop }
        catch { Write-Host "  $($_.Exception.Message)"; return $false }
        return (Get-Service WSLService).Status -eq "Running"
    }

    Write-Host ">>> WSLService must be restarted as administrator - approve the prompt"
    $marker = Join-Path $env:TEMP "recall-wsl-restart-$PID.txt"
    Remove-Item $marker -Force -ErrorAction SilentlyContinue
    $inner = "try { Restart-Service WSLService -Force -ErrorAction Stop; 'ok' } " +
             "catch { `$_.Exception.Message } | Out-File -FilePath '$marker' -Encoding utf8"

    try {
        Start-Process powershell.exe -Verb RunAs -Wait -ErrorAction Stop `
            -ArgumentList "-NoProfile", "-WindowStyle", "Hidden", "-Command", $inner
    }
    catch {
        # Declined, or left unanswered until the prompt gave up.
        Write-Host "  the elevation prompt was not accepted"
        return $false
    }

    if (-not (Test-Path $marker)) { return $false }
    $result = (Get-Content $marker -Raw).Trim()
    Remove-Item $marker -Force -ErrorAction SilentlyContinue
    if ($result -ne "ok") { Write-Host "  $result"; return $false }
    return $true
}

# The recovery ladder for a wedged engine, cheapest rung first.
#
# Worked out the hard way on this machine. `wsl --shutdown` is the documented
# fix and needs no elevation, so it goes first — but when the VM is wedged
# badly enough it hangs rather than returning, and leaves its own blocked
# clients behind. Only restarting WSLService clears that, and that needs
# administrator. Below those two rungs is a reboot, which nothing here can do
# for you.
function Repair-DockerEngine {
    Write-Host ">>> stopping Docker Desktop"
    Get-Process 'Docker Desktop', 'com.docker.backend', 'com.docker.build', 'com.docker.dev-envs' `
        -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3

    Write-Host ">>> wsl --shutdown"
    $shutdown = Invoke-Capped { wsl.exe --shutdown 2>&1 } 45
    if ($shutdown.TimedOut) {
        Write-Host "  hung - only the service restart clears this"
        # Blocked clients never return on their own, and the service will not
        # come down cleanly underneath them. Safe to take out here and nowhere
        # else: anything still talking to a wedged VM is already lost.
        Get-Process wsl -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    }

    $list = Invoke-Capped { wsl.exe --list --verbose 2>&1 } 25
    if ($shutdown.TimedOut -or $list.TimedOut) {
        if (-not (Restart-WslService)) {
            Write-Host ""
            Write-Host "Could not clear the WSL VM. Reboot and try again."
            return $false
        }
        $list = Invoke-Capped { wsl.exe --list --verbose 2>&1 } 25
        if ($list.TimedOut) {
            Write-Host "WSL still is not answering after restarting the service. Reboot and try again."
            return $false
        }
    }

    $exe = Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe"
    if (-not (Test-Path $exe)) {
        Write-Host "WSL is healthy again, but Docker Desktop is not at $exe."
        Write-Host "Start it yourself, wait for 'Engine running', then build again."
        return $false
    }

    Write-Host ">>> starting Docker Desktop"
    Start-Process $exe
    $deadline = (Get-Date).AddSeconds(240)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 6
        if ((Test-DockerEngine).Ready) {
            Write-Host ">>> engine is answering again"
            return $true
        }
    }

    Write-Host "Docker Desktop started but its engine did not come up within four minutes."
    return $false
}

# Checked first: without Docker the build otherwise fails with no explanation.
#
# "Docker Desktop is not running" and "Docker Desktop is running but the Linux
# VM behind it is wedged" need different fixes, and they are told apart by
# whether the engine answers at all: a dead engine has no pipe to talk to, while
# a wedged one answers the pipe with a 500. Saying "open Docker Desktop" to
# someone whose Docker Desktop is already open sends them in circles.
#
# The repair is behind -FixDocker rather than automatic: it kills Docker Desktop
# and every WSL client on the machine, which is not something a build should do
# to someone who only asked for an APK.
$dockerReady = $false
if (Get-Command docker.exe -ErrorAction SilentlyContinue) {
    $probe = Test-DockerEngine
    $dockerReady = $probe.Ready
    if (-not $dockerReady) {
        $desktopUp = [bool](Get-Process 'Docker Desktop' -ErrorAction SilentlyContinue)
        $wedged = $desktopUp -or $probe.Output -match 'Internal Server Error|500'

        if ($wedged -and $FixDocker) {
            Write-Host "Docker Desktop is running, but its Linux engine is not answering. Repairing:"
            $dockerReady = Repair-DockerEngine
        }
        elseif ($wedged) {
            Write-Host "Docker Desktop is running, but its Linux engine is not answering:"
            Write-Host "  $($probe.Output.Trim())"
            Write-Host ""
            Write-Host "The WSL VM behind the engine has usually hung. Either run this build again with"
            Write-Host "  -FixDocker"
            Write-Host "which stops Docker Desktop, clears the VM and starts it back up, or do it by hand"
            Write-Host "in an ADMIN PowerShell:"
            Write-Host "  Restart-Service WSLService -Force"
            Write-Host "then start Docker Desktop again. If both fail, reboot."
        }
        else {
            Write-Host "Docker is installed but not running. Open Docker Desktop, wait until it says 'Engine running', then try again."
        }
    }
}
else {
    Write-Host "Docker is not installed on this computer. Install Docker Desktop, restart the terminal, then try again."
}
if (-not $dockerReady) { exit 1 }

$env:DOCKER_BUILDKIT = "1"

# --- Base image, pulled up front with retries ---------------------------------
# BuildKit's "load metadata for <image>" step has no retry of its own, so one
# dropped TLS handshake on the way to ghcr.io kills the build before it starts:
#   ERROR: failed to solve: ghcr.io/cirruslabs/android-sdk:36: failed to resolve
#   source metadata ... Head "https://ghcr.io/v2/...": net/http: TLS handshake
#   timeout
# Docker's handshake timeout is a flat 10s and the proxy here regularly takes
# longer than that on a cold connection. Pulling the image here instead fixes it
# twice over: `docker pull` retries on its own and gets another five tries from
# the loop below, and once the image is in the local store BuildKit resolves it
# locally and stops touching the registry on every later build.
$baseImage = (Select-String -Path "Dockerfile.android" -Pattern '^FROM\s+(\S+)' |
    Select-Object -First 1).Matches[0].Groups[1].Value

$ErrorActionPreference = "Continue"
docker.exe image inspect $baseImage 2>&1 | Out-Null
$haveBase = $LASTEXITCODE -eq 0
if (-not $haveBase) {
    foreach ($attempt in 1..5) {
        Write-Host ">>> pulling $baseImage (attempt $attempt/5)"
        docker.exe pull $baseImage
        if ($LASTEXITCODE -eq 0) { $haveBase = $true; break }
        if ($attempt -lt 5) { Start-Sleep -Seconds (10 * $attempt) }
    }
}
$ErrorActionPreference = "Stop"
if (-not $haveBase) {
    Write-Host "Could not pull $baseImage after 5 attempts. ghcr.io has to be reachable for the first build; check the network or proxy, then try again."
    exit 1
}

$versionFile = "android-version-code.txt"
# Counted locally, for every kind of build: one above the last successful one.
if ($VersionCode -lt 1) {
    $VersionCode = [int](Get-Content $versionFile -TotalCount 1) + 1
}

$buildArgs = @("--build-arg", "VERSION_CODE=$VersionCode")
$apk = "app-release-v$VersionCode.apk"
$built = "app-release.apk"

# ABIs for production builds: APK_ABIS from the environment or .env, else all four.
$abis = Get-Setting "APK_ABIS"
# Bundles skip the emulator-only x86 ABIs: Play devices don't use them, and compiling
# all four can run the Docker VM out of memory on a 16 GB machine.
if (-not $abis -and $Aab) { $abis = "armeabi-v7a,arm64-v8a" }
if (-not $abis) { $abis = "armeabi-v7a,arm64-v8a,x86,x86_64" }

# --- Paid plan ----------------------------------------------------------------
# Online Gemini analysis is the paid feature, so an APK with no plan cannot use
# it at all — which is what makes a plain `pnpm apk` useless for trying it. Every
# build that is not for a store therefore comes with the monthly plan active
# (`-ForcePlan none` for a free one), standing in for a purchase everywhere:
# the plan shows as active, reminders stop being counted, online analysis gets
# its monthly allowance.
#
# A store build gets the opposite treatment: the plan is cleared and
# STORE_BUILD=1 is set, which makes the app refuse a forced plan however the
# bundle was built. Passing both as build args rather than letting the container
# read .env is what makes that reliable — see Dockerfile.android.
$plan = ""
if ($Production -and $ForcePlan) {
    throw "-ForcePlan cannot be used with -Production: a store build never hands itself a plan."
}
if (-not $Production) {
    if (-not $ForcePlan) { $ForcePlan = (Get-Setting "EXPO_PUBLIC_DEV_FORCE_PLAN") }
    # Anything unknown in .env would otherwise be ignored silently and leave a
    # free build, which looks exactly like this script not working.
    if ($ForcePlan -and $ForcePlan -notin @("monthly", "sixMonths", "none")) {
        throw "EXPO_PUBLIC_DEV_FORCE_PLAN in .env is '$ForcePlan'; expected monthly, sixMonths or none."
    }
    if (-not $ForcePlan) { $ForcePlan = "monthly" }
    $plan = if ($ForcePlan -eq "none") { "" } else { $ForcePlan }
    Write-Host $(if ($plan) { "Plan: $plan, active without a purchase" } else { "Plan: none (free user)" })
}
$buildArgs += @("--build-arg", "FORCE_PLAN=$plan")

if ($Production) {
    if (-not (Test-Path "credentials.json")) {
        throw "credentials.json not found. Restore it and the keystore from your backup."
    }
    $keystore = (Get-Content "credentials.json" -Raw | ConvertFrom-Json).android.keystore
    if (-not (Test-Path $keystore.keystorePath)) {
        throw "Keystore not found: $($keystore.keystorePath)"
    }
    Write-Host "Production build, version code $VersionCode"
    if (-not (Test-Path ".env")) {
        Write-Warning "No .env file: this build will have Supabase backup disabled."
    }

    # Passed as env-backed secrets so they never appear on the command line.
    $env:KS_PASS = $keystore.keystorePassword
    $env:KEY_ALIAS = $keystore.keyAlias
    $env:KEY_PASS = $keystore.keyPassword

    $buildArgs += @(
        "--build-arg", "ABIS=$abis",
        "--build-arg", "UPDATE_CHANNEL=production",
        "--build-arg", "STORE_BUILD=1",
        "--build-arg", "SIGN_ID=$((Get-FileHash $keystore.keystorePath).Hash)",
        "--secret", "id=keystore,src=$($keystore.keystorePath)",
        "--secret", "id=ks_pass,env=KS_PASS",
        "--secret", "id=key_alias,env=KEY_ALIAS",
        "--secret", "id=key_pass,env=KEY_PASS"
    )
    $apk = "app-production-$($abis -replace ',', '_')-v$VersionCode.apk"
}

if ($Aab) {
    if (-not $Production) { throw "-Aab needs -Production (use: pnpm aab:prod)." }
    if ($Dev) { throw "-Aab cannot be combined with -Dev." }
    $buildArgs += @("--build-arg", "FORMAT=aab")
    $built = "app-release.aab"
    # Google Play splits the bundle per device; the ABIs come from APK_ABIS (default: the two ARM ones).
    $apk = "app-production-v$VersionCode.aab"
}

if ($Dev) {
    $buildArgs += @("--build-arg", "VARIANT=debug", "--build-arg", "ABIS=arm64-v8a")
    $built = "app-debug.apk"
    $apk = "app-debug-v$VersionCode.apk"
}

# Built into a scratch folder first so one variant never overwrites the other.
$staging = "build-output\.staging-$apk"

try {
    docker.exe build `
        @buildArgs `
        --target export `
        --output "type=local,dest=./$staging" `
        -f Dockerfile.android `
        .
    $exitCode = $LASTEXITCODE
}
finally {
    Remove-Item Env:KS_PASS, Env:KEY_ALIAS, Env:KEY_PASS -ErrorAction SilentlyContinue
}

if ($exitCode -ne 0) {
    $kind = if ($Aab) { "AAB" } else { "APK" }
    Write-Host "$kind build failed (docker exit code $exitCode)"
    exit $exitCode
}

# Antivirus scanners and Docker Desktop itself can keep the freshly exported
# file open for a few seconds, and an hour-long build is worth retrying for.
foreach ($attempt in 1..10) {
    try {
        Move-Item "$staging\$built" "build-output\$apk" -Force
        break
    }
    catch {
        if ($attempt -eq 10) { throw }
        Write-Host "The built file is still locked by another process (attempt $attempt/10), retrying..."
        Start-Sleep -Seconds 3
    }
}
Remove-Item $staging -Recurse -Force
Set-Content $versionFile $VersionCode

Write-Host "$(if ($Aab) { 'AAB' } else { 'APK' }) ready at $root\build-output\$apk"
