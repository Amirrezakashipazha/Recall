# Makes the .bin that Cafe Bazaar wants instead of an .aab, using bundle-signer.
#
# Usage:
#   pnpm bin:bazaar                       uses the newest .aab in build-output
#   pnpm bin:bazaar -Aab path\to\x.aab    uses the .aab you name
#
# Needs Java 8+ and the jar from https://github.com/cafebazaar/bundle-signer/releases
# saved as tools\bundlesigner.jar (or point BUNDLESIGNER_JAR at it).
# Signs with the keystore named in credentials.json. The .bin lands next to the .aab.

param(
    [string]$Aab
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $Aab) {
    $latest = Get-ChildItem "build-output\*.aab" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $latest) { throw "No .aab in build-output. Run pnpm aab:prod first, or pass -Aab <file>." }
    $Aab = $latest.FullName
}
if (-not (Test-Path $Aab)) { throw "AAB not found: $Aab" }

$jar = if ($env:BUNDLESIGNER_JAR) { $env:BUNDLESIGNER_JAR } else { "tools\bundlesigner.jar" }
if (-not (Test-Path $jar)) { throw "$jar not found. Download bundlesigner-*.jar from the bundle-signer releases page and save it there." }
if (-not (Get-Command java.exe -ErrorAction SilentlyContinue)) { throw "Java is not installed (need 8 or newer)." }
if (-not (Test-Path "credentials.json")) { throw "credentials.json not found." }

$keystore = (Get-Content "credentials.json" -Raw | ConvertFrom-Json).android.keystore
if (-not (Test-Path $keystore.keystorePath)) { throw "Keystore not found: $($keystore.keystorePath)" }

$outDir = Split-Path -Parent (Resolve-Path $Aab)

# Passwords go through env vars so they never show on the command line.
$env:KS_PASS = $keystore.keystorePassword
$env:KEY_PASS = $keystore.keyPassword
try {
    java.exe -jar $jar genbin --bundle $Aab --bin $outDir `
        --v2-signing-enabled true --v3-signing-enabled false `
        --ks $keystore.keystorePath --ks-key-alias $keystore.keyAlias `
        --ks-pass env:KS_PASS --key-pass env:KEY_PASS
    if ($LASTEXITCODE -ne 0) { throw "bundle-signer failed (exit $LASTEXITCODE)" }
}
finally {
    Remove-Item Env:KS_PASS, Env:KEY_PASS -ErrorAction SilentlyContinue
}

Write-Host "Done. Upload the .bin in $outDir to Bazaar (not the .aab)."
