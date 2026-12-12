# Builds the Android preview APK in Docker (no EAS, no rate limit) and copies
# it out to .\build-output\app-release.apk
#
# Usage: .\scripts\build-apk-docker.ps1

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$env:DOCKER_BUILDKIT = "1"

docker build `
    --target export `
    --output type=local,dest=./build-output `
    -f Dockerfile.android `
    .

if ($LASTEXITCODE -ne 0) {
    Write-Host "APK build failed (docker exit code $LASTEXITCODE)"
    exit $LASTEXITCODE
}

Write-Host "APK ready at $root\build-output\app-release.apk"
