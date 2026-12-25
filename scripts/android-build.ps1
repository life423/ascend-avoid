param([ValidateSet('Debug','Release')][string]$Configuration = 'Debug', [ValidateSet('production','owner','test')][string]$Target = 'production', [string]$ProjectCacheDirectory)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'android-target.ps1')
$targetConfig = Get-AndroidTarget -Name $Target
$repoRoot = Split-Path -Parent $PSScriptRoot
$projectCacheArguments = @()
if ($ProjectCacheDirectory) {
    $projectCacheArguments = @('--project-cache-dir', [IO.Path]::GetFullPath($ProjectCacheDirectory))
}
$toolRoot = Join-Path $env:USERPROFILE '.android/ascend-avoid-build'
$configPath = Join-Path $toolRoot 'toolchain.json'
if (-not (Test-Path -LiteralPath $configPath)) { throw 'Run scripts/android-setup.ps1 -AcceptLicenses first.' }
$toolchain = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$environmentNames = @('JAVA_HOME','ANDROID_HOME','ASCEND_ANDROID_KEYSTORE','ASCEND_ANDROID_STORE_PASSWORD')
$previousEnvironment = @{}
foreach ($name in $environmentNames) { $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
try {
    $env:JAVA_HOME = $toolchain.javaHome
    $env:ANDROID_HOME = $toolchain.sdkRoot
    if ($Configuration -eq 'Release') {
        $keyRoot = Join-Path $env:USERPROFILE '.android/ascend-avoid-signing'
        $keyFile = Join-Path $keyRoot 'upload.jks'
        $passwordFile = Join-Path $keyRoot 'password.xml'
        if (!(Test-Path -LiteralPath $keyFile) -or !(Test-Path -LiteralPath $passwordFile)) {
            throw 'Restore the existing upload key and matching password before signing a release. Use android:debug for a development build.'
        }
        $password = Import-Clixml -LiteralPath $passwordFile
        $env:ASCEND_ANDROID_STORE_PASSWORD = [Net.NetworkCredential]::new('', $password).Password
        $env:ASCEND_ANDROID_KEYSTORE = $keyFile
    }
    Push-Location (Join-Path $repoRoot 'android')
    try {
        $tasks = @('assembleDebug')
        if ($Configuration -eq 'Release') {
            $tasks = @('assembleRelease','lintRelease')
            if ($targetConfig.buildBundle) { $tasks += 'bundleRelease' }
        }
        & .\gradlew.bat @tasks "-PascendTarget=$Target" '--console=plain' '--no-daemon' @projectCacheArguments
        if ($LASTEXITCODE -ne 0) { throw "Android build failed ($LASTEXITCODE)" }
    } finally { Pop-Location }
    $artifacts = $targetConfig.artifactRoot
    $outputs = Join-Path $repoRoot "android/app/build/$Target/outputs"
    New-Item -ItemType Directory -Force -Path $artifacts | Out-Null
    if ($Configuration -eq 'Release') {
        Copy-Item -LiteralPath (Join-Path $outputs 'apk/release/app-release.apk') -Destination (Join-Path $artifacts "$($targetConfig.artifactName).apk") -Force
        if ($targetConfig.buildBundle) {
            Copy-Item -LiteralPath (Join-Path $outputs 'bundle/release/app-release.aab') -Destination (Join-Path $artifacts "$($targetConfig.artifactName).aab") -Force
        }
        & (Join-Path $PSScriptRoot 'android-assetlinks.ps1') -Target $Target -ExportOnly
    } else {
        Copy-Item -LiteralPath (Join-Path $outputs 'apk/debug/app-debug.apk') -Destination (Join-Path $artifacts "$($targetConfig.artifactName)-debug.apk") -Force
    }
    Get-ChildItem -LiteralPath $artifacts | Select-Object Name,Length
} finally {
    foreach ($name in $environmentNames) { [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], 'Process') }
}
