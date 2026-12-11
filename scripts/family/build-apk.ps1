# FAMILY: build the Dar Android APK on this PC, so it can be installed on phones
# and attached to a GitHub release. GitHub Actions is not used (free minutes ran out).
#
#   powershell -File scripts/family/build-apk.ps1                  # debug APK, installs on any phone
#   powershell -File scripts/family/build-apk.ps1 -Release         # release APK, signed if a keystore is set
#   powershell -File scripts/family/build-apk.ps1 -SkipWeb         # reuse frontend/build from the last run
#
# Release signing reads these environment variables (set them once in your user profile):
#   DAR_KEYSTORE         path to the .jks or .keystore file
#   DAR_KEY_ALIAS        key alias inside it
#   DAR_KEYSTORE_PASS    keystore password
#   DAR_KEY_PASS         key password (defaults to the keystore password)
# Without them, -Release leaves the APK unsigned, and phones will refuse to install it.
#
# Needs Node.js, the Android SDK (ANDROID_HOME, or Android Studio's default location),
# and JDK 17 or newer. The output goes to dist/apk/.

param(
    [switch]$Release,
    [switch]$SkipWeb
)

$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root

$gradle = Get-Content 'frontend/android/app/build.gradle' -Raw
$version = ([regex]'versionName "([^"]+)"').Match($gradle).Groups[1].Value
if (-not $version) { throw 'Could not read versionName from frontend/android/app/build.gradle' }

if (-not $SkipWeb) {
    Write-Host '==> Building the web app'
    Push-Location frontend
    if (-not (Test-Path 'node_modules')) { npm ci }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'npm run build failed' }
    Pop-Location
}

Write-Host '==> Copying the web build into the Android project'
Push-Location frontend
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw 'npx cap sync android failed' }
Pop-Location

$task = if ($Release) { 'assembleRelease' } else { 'assembleDebug' }
Write-Host "==> Running Gradle $task"
Push-Location frontend/android
& .\gradlew.bat $task
if ($LASTEXITCODE -ne 0) { throw "Gradle $task failed" }
Pop-Location

$variant = if ($Release) { 'release' } else { 'debug' }
$outDir = Join-Path $root "frontend/android/app/build/outputs/apk/$variant"
$apk = Get-ChildItem $outDir -Filter '*.apk' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $apk) { throw "No APK found in $outDir" }

$dest = Join-Path $root 'dist/apk'
New-Item -ItemType Directory -Force -Path $dest | Out-Null

if ($Release -and $env:DAR_KEYSTORE) {
    # Find the newest build-tools folder, which has zipalign and apksigner.
    $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
    $buildTools = Get-ChildItem (Join-Path $sdk 'build-tools') -Directory | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $buildTools) { throw "No Android build-tools found under $sdk" }
    $zipalign = Join-Path $buildTools.FullName 'zipalign.exe'
    $apksigner = Join-Path $buildTools.FullName 'apksigner.bat'

    $aligned = Join-Path $dest 'aligned.apk'
    Write-Host '==> Aligning the APK'
    & $zipalign -f -p 4 $apk.FullName $aligned
    if ($LASTEXITCODE -ne 0) { throw 'zipalign failed' }

    $keyPass = if ($env:DAR_KEY_PASS) { $env:DAR_KEY_PASS } else { $env:DAR_KEYSTORE_PASS }
    $signed = Join-Path $dest "Dar-$version-release.apk"
    Write-Host '==> Signing the APK'
    & $apksigner sign --ks $env:DAR_KEYSTORE --ks-key-alias $env:DAR_KEY_ALIAS `
        --ks-pass "pass:$($env:DAR_KEYSTORE_PASS)" --key-pass "pass:$keyPass" `
        --out $signed $aligned
    if ($LASTEXITCODE -ne 0) { throw 'apksigner failed' }
    Remove-Item $aligned -Force
    Write-Host "Signed APK: $signed"
} else {
    $name = "Dar-$version-$variant.apk"
    Copy-Item $apk.FullName (Join-Path $dest $name) -Force
    if ($Release) { Write-Host 'No DAR_KEYSTORE set, so the release APK is unsigned and will not install.' }
    Write-Host "APK: $(Join-Path $dest $name)"
}
