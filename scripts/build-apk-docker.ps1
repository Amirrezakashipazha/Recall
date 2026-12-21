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
    [int]$VersionCode
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Checked first: without Docker the build otherwise fails with no explanation.
$dockerReady = $false
if (Get-Command docker.exe -ErrorAction SilentlyContinue) {
    $ErrorActionPreference = "Continue"
    docker.exe version --format "{{.Server.Version}}" 2>&1 | Out-Null
    $dockerReady = $LASTEXITCODE -eq 0
    $ErrorActionPreference = "Stop"
    if (-not $dockerReady) {
        Write-Host "Docker is installed but not running. Open Docker Desktop, wait until it says 'Engine running', then try again."
    }
}
else {
    Write-Host "Docker is not installed on this computer. Install Docker Desktop, restart the terminal, then try again."
}
if (-not $dockerReady) { exit 1 }

$env:DOCKER_BUILDKIT = "1"

$versionFile = "android-version-code.txt"
# Counted locally, for every kind of build: one above the last successful one.
if ($VersionCode -lt 1) {
    $VersionCode = [int](Get-Content $versionFile -TotalCount 1) + 1
}

$buildArgs = @("--build-arg", "VERSION_CODE=$VersionCode")
$apk = "app-release-v$VersionCode.apk"
$built = "app-release.apk"

# ABIs for production builds: APK_ABIS from the environment or .env, else all four.
$abis = $env:APK_ABIS
if (-not $abis -and (Test-Path ".env")) {
    $line = Get-Content ".env" | Where-Object { $_ -match "^\s*APK_ABIS\s*=" } | Select-Object -First 1
    if ($line) { $abis = ($line -split "=", 2)[1].Trim().Trim('"').Trim("'") }
}
# Bundles skip the emulator-only x86 ABIs: Play devices don't use them, and compiling
# all four can run the Docker VM out of memory on a 16 GB machine.
if (-not $abis -and $Aab) { $abis = "armeabi-v7a,arm64-v8a" }
if (-not $abis) { $abis = "armeabi-v7a,arm64-v8a,x86,x86_64" }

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

Move-Item "$staging\$built" "build-output\$apk" -Force
Remove-Item $staging -Recurse -Force
Set-Content $versionFile $VersionCode

Write-Host "$(if ($Aab) { 'AAB' } else { 'APK' }) ready at $root\build-output\$apk"
