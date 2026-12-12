# Builds an Android APK in Docker (no EAS, no rate limit) and copies it out to
# .\build-output\
#
# Usage:
#   pnpm apk                         preview-style APK, debug signed
#   pnpm apk:dev                     development client APK, loads JS from pnpm start
#   pnpm apk:prod                    production APK: arm64-v8a, release signed,
#                                    next version code picked automatically
#   pnpm apk:prod -VersionCode 25    same, with a version code you choose
#
# -Production signs with the key named in credentials.json. Both are local and
# ignored by git: back them up, updates must be signed with the same key.
# The last version code used is kept in android-version-code.txt.

param(
    [switch]$Production,
    [switch]$Dev,
    [int]$VersionCode
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$env:DOCKER_BUILDKIT = "1"

$buildArgs = @()
$apk = "app-release.apk"
$built = "app-release.apk"
$versionFile = "android-version-code.txt"

if ($Production) {
    if (-not (Test-Path "credentials.json")) {
        throw "credentials.json not found. Restore it and the keystore from your backup."
    }
    $keystore = (Get-Content "credentials.json" -Raw | ConvertFrom-Json).android.keystore
    if (-not (Test-Path $keystore.keystorePath)) {
        throw "Keystore not found: $($keystore.keystorePath)"
    }
    # Counted locally: one above the last successful production build.
    if ($VersionCode -lt 1) {
        $VersionCode = [int](Get-Content $versionFile) + 1
    }
    Write-Host "Production build, version code $VersionCode"
    if (-not (Test-Path ".env")) {
        Write-Warning "No .env file: this build will have Supabase backup disabled."
    }

    # Passed as env-backed secrets so they never appear on the command line.
    $env:KS_PASS = $keystore.keystorePassword
    $env:KEY_ALIAS = $keystore.keyAlias
    $env:KEY_PASS = $keystore.keyPassword

    $buildArgs = @(
        "--build-arg", "ABIS=arm64-v8a",
        "--build-arg", "VERSION_CODE=$VersionCode",
        "--build-arg", "UPDATE_CHANNEL=production",
        "--build-arg", "SIGN_ID=$((Get-FileHash $keystore.keystorePath).Hash)",
        "--secret", "id=keystore,src=$($keystore.keystorePath)",
        "--secret", "id=ks_pass,env=KS_PASS",
        "--secret", "id=key_alias,env=KEY_ALIAS",
        "--secret", "id=key_pass,env=KEY_PASS"
    )
    $apk = "app-production-arm64-v8a.apk"
}

if ($Dev) {
    $buildArgs = @("--build-arg", "VARIANT=debug", "--build-arg", "ABIS=arm64-v8a")
    $apk = $built = "app-debug.apk"
}

# Built into a scratch folder first so one variant never overwrites the other.
$staging = "build-output\.staging-$apk"

try {
    docker build `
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
    Write-Host "APK build failed (docker exit code $exitCode)"
    exit $exitCode
}

Move-Item "$staging\$built" "build-output\$apk" -Force
Remove-Item $staging -Recurse -Force
if ($Production) { Set-Content $versionFile $VersionCode }

Write-Host "APK ready at $root\build-output\$apk"
