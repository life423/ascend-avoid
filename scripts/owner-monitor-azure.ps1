#requires -Version 7.2
<#
.SYNOPSIS
Prepares the dedicated Ascend Avoid owner-monitor store and application settings.
.DESCRIPTION
Without -Apply (or with -WhatIf), prints an OFFLINE plan and returns before reading
credentials, invoking Azure CLI or sending network requests. Review and approve
new Azure usage before an operator supplies -Apply. See docs/OWNER_MONITOR_AZURE.md.
#>
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'Medium')]
param(
    [switch] $Apply,
    [guid] $SubscriptionId = [guid]::Empty,
    [ValidatePattern('^$|^[a-z0-9]{3,24}$')]
    [string] $StorageAccountName = '',
    [string] $ContainerName = '',
    [string] $ConfigPath = (Join-Path ([Environment]::GetFolderPath('UserProfile')) '.ascend-avoid/owner-config.json'),
    [string] $AndroidConfigPath = '',
    [string] $FcmServiceAccountPath = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$resourceGroup = 'ascend-avoid-rg'
$appName = 'ascend-avoid'
$location = 'eastus'
$blobContainer = 'player-monitor'
$blobName = 'owner-monitor.json'
$storageApi = '2023-05-01'
$appApi = '2025-07-01'
$roleApi = '2022-04-01'
$roleGuid = 'ba92f5b4-2d11-453d-a403-e96b0029c9fe' # Storage Blob Data Contributor
$accountLabel = if ($StorageAccountName) { $StorageAccountName } else { '<choose-unique-account-name>' }
$subscriptionLabel = if ($SubscriptionId -ne [guid]::Empty) { $SubscriptionId.ToString() } else { '<explicit-subscription-id>' }

Write-Output "Owner-monitor plan: subscription $subscriptionLabel; $resourceGroup / $location."
Write-Output "Dedicated StorageV2 account ${accountLabel}: Standard_LRS, Hot, HTTPS/TLS 1.2, anonymous blobs and Shared Key disabled."
Write-Output "Private container $blobContainer; app-created blob $blobName; no existing history is initialized or overwritten."
Write-Output "Existing app ${appName}: system identity; Blob Data Contributor at this container only; require Single revision and maxReplicas=1."
Write-Output 'Merge three owner secrets and six OWNER_ environment settings; preserve other secrets, containers, images, ingress and scale.'
if ($AndroidConfigPath -or $FcmServiceAccountPath) {
    Write-Output 'Optional native Android plan: validate both private files, then merge two FCM secrets and two environment references; retain browser devices and player history.'
    Write-Output 'Both -AndroidConfigPath and -FcmServiceAccountPath are required on Apply. No Google project, key, role, billing plan or device registration is changed by this script.'
}
Write-Output 'Configuration stays in memory; no credentials in process arguments, temporary payloads or script output.'

# This early return is deliberate: preview must work without az, login or keys.
if (-not $Apply -or $WhatIfPreference) {
    Write-Output 'OFFLINE PREVIEW ONLY. No configuration was read and no Azure requests were made. Resource existence, permissions and costs have not been validated.'
    Write-Output 'After explicit approval of the new usage, supply -Apply, -SubscriptionId and -StorageAccountName. See docs/OWNER_MONITOR_AZURE.md.'
    return
}

function Stop-Setup([string] $Message) {
    $exception = [InvalidOperationException]::new($Message)
    $exception.Data['OwnerMonitorSafe'] = $true
    throw $exception
}

function Invoke-Arm {
    param(
        [ValidateSet('GET', 'POST', 'PUT', 'PATCH')] [string] $Method,
        [string] $Path,
        [string] $Operation,
        [object] $Body = $null,
        [switch] $AllowNotFound,
        [string] $ETag = ''
    )
    # Do not permit a pagination URL to send the token to another host.
    $uri = if ($Path.StartsWith('/')) { [uri]("https://management.azure.com$Path") } else { [uri]$Path }
    if ($uri.Scheme -ne 'https' -or $uri.Host -ne 'management.azure.com' -or -not $uri.IsDefaultPort -or
        $uri.UserInfo -or -not $uri.AbsolutePath.StartsWith("/subscriptions/$SubscriptionId/", [StringComparison]::OrdinalIgnoreCase)) {
        Stop-Setup 'Refused an ARM request outside the selected subscription and management endpoint.'
    }
    $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::new($Method), $uri)
    $response = $null
    try {
        if ($ETag) { [void]$request.Headers.TryAddWithoutValidation('If-Match', $ETag) }
        if ($null -ne $Body) {
            $payload = ConvertTo-Json -InputObject $Body -Depth 80 -Compress
            $request.Content = [System.Net.Http.StringContent]::new($payload, [Text.Encoding]::UTF8, 'application/json')
            $payload = $null
        }
        try { $response = $script:armClient.SendAsync($request).GetAwaiter().GetResult() }
        catch { Stop-Setup "$Operation failed during the ARM request. Response content is suppressed." }
        if ($AllowNotFound -and [int]$response.StatusCode -eq 404) { return $null }
        if (-not $response.IsSuccessStatusCode) {
            Stop-Setup "$Operation failed (HTTP $([int]$response.StatusCode)). Response content is suppressed; check permissions, conflicts and Azure service status."
        }
        $raw = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        $data = if ([string]::IsNullOrWhiteSpace($raw)) { @{} } else { ConvertFrom-Json -InputObject $raw -AsHashtable -Depth 80 }
        $raw = $null
        return @{ Data = $data; ETag = if ($response.Headers.ETag) { $response.Headers.ETag.ToString() } else { '' } }
    }
    finally {
        if ($response) { $response.Dispose() }
        $request.Dispose()
    }
}

function Get-App {
    Invoke-Arm GET "$script:appId`?api-version=$appApi" 'Read existing Container App'
}

function Get-Secrets {
    $reply = Invoke-Arm POST "$script:appId/listSecrets?api-version=$appApi" 'Read existing app secrets privately'
    return ,@($reply.Data['value'])
}

function Assert-App([System.Collections.IDictionary] $App) {
    if (($App['location'] -replace '\s', '') -ine $location) { Stop-Setup 'Existing app is not in eastus; review the deployment target.' }
    $properties = $App['properties']
    if ($properties['provisioningState'] -ine 'Succeeded') { Stop-Setup 'Wait for the existing Container App deployment to finish before running setup.' }
    if ($properties['configuration']['activeRevisionsMode'] -ine 'Single' -or
        $properties['template']['scale']['maxReplicas'] -ne 1) {
        Stop-Setup 'Presence requires Single revision mode and maxReplicas=1. Review scaling separately; this script will not change it.'
    }
    $containers = @($properties['template']['containers'])
    if ($ContainerName) {
        $matches = @($containers | Where-Object { $_['name'] -ceq $ContainerName })
        if ($matches.Count -ne 1) { Stop-Setup 'ContainerName must match exactly one existing app container.' }
    }
    elseif ($containers.Count -ne 1) { Stop-Setup 'The app has multiple containers; supply the existing game ContainerName explicitly.' }
}

function Get-GameContainer([System.Collections.IDictionary] $App) {
    $containers = @($App['properties']['template']['containers'])
    if ($ContainerName) { return ($containers | Where-Object { $_['name'] -ceq $ContainerName }) }
    return $containers[0]
}

function Assert-Storage([System.Collections.IDictionary] $Account) {
    $tags = $Account['tags'] ?? @{}
    $properties = $Account['properties']
    if ($tags['purpose'] -cne 'ascend-avoid-player-monitor' -or $tags['containerAppId'] -ine $script:appId) {
        Stop-Setup 'Storage account already exists without this setup ownership tag. Refusing to adopt or alter another data store.'
    }
    if (($Account['location'] -replace '\s', '') -ine $location -or $Account['kind'] -cne 'StorageV2' -or
        $Account['sku']['name'] -cne 'Standard_LRS' -or $properties['accessTier'] -cne 'Hot' -or
        $properties['allowBlobPublicAccess'] -ne $false -or $properties['allowSharedKeyAccess'] -ne $false -or
        $properties['supportsHttpsTrafficOnly'] -ne $true -or $properties['minimumTlsVersion'] -cne 'TLS1_2' -or
        $properties['publicNetworkAccess'] -cne 'Enabled') {
        Stop-Setup 'Existing monitor storage differs from the reviewed private Hot/LRS configuration. Review it manually; setup will not reset it.'
    }
    if ($properties['provisioningState'] -ine 'Succeeded') { Stop-Setup 'Wait for storage provisioning to finish, then rerun the same setup.' }
}

function Read-NativeConfiguration {
    param([string] $AndroidPath, [string] $ServiceAccountPath)
    if (-not $AndroidPath -or -not $ServiceAccountPath) {
        Stop-Setup 'Supply both AndroidConfigPath and FcmServiceAccountPath, or neither. No partial FCM setup is allowed.'
    }
    try {
        $androidFile = Get-Item -LiteralPath $AndroidPath
        $serviceFile = Get-Item -LiteralPath $ServiceAccountPath
        if ($androidFile.PSIsContainer -or $androidFile.Length -gt 4096 -or
            $serviceFile.PSIsContainer -or $serviceFile.Length -gt 20000) { throw 'Invalid private file size.' }
        $android = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($androidFile.FullName)) -AsHashtable
        $service = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($serviceFile.FullName)) -AsHashtable
        if ($android -isnot [Collections.IDictionary] -or $service -isnot [Collections.IDictionary]) { throw 'Expected JSON objects.' }
    }
    catch { Stop-Setup 'Could not read the two small private Firebase JSON files. Details suppressed; do not paste their contents into the command.' }
    if ($android['projectId'] -isnot [string] -or $android['projectId'] -cnotmatch '^[a-z][a-z0-9-]{4,28}[a-z0-9]$' -or
        $android['gcmSenderId'] -isnot [string] -or $android['gcmSenderId'] -cnotmatch '^\d{6,20}$' -or
        $android['applicationId'] -isnot [string] -or $android['applicationId'] -cnotmatch ('^1:' + [regex]::Escape($android['gcmSenderId']) + ':android:[a-f0-9]{8,64}$') -or
        $android['apiKey'] -isnot [string] -or $android['apiKey'] -cnotmatch '^[A-Za-z0-9_-]{30,100}$' -or
        ($android.Contains('packageName') -and $android['packageName'] -cne 'io.drewclark.ascendavoid')) {
        Stop-Setup 'Android options must match the flat Firebase configuration for io.drewclark.ascendavoid, including consistent applicationId and gcmSenderId.'
    }
    $emailPattern = '^[a-z0-9-]+@' + [regex]::Escape($android['projectId']) + '\.iam\.gserviceaccount\.com$'
    if ($service['type'] -cne 'service_account' -or $service['project_id'] -cne $android['projectId'] -or
        $service['client_email'] -isnot [string] -or $service['client_email'] -cnotmatch $emailPattern -or
        ($service.Contains('token_uri') -and $service['token_uri'] -cne 'https://oauth2.googleapis.com/token') -or
        $service['private_key'] -isnot [string] -or $service['private_key'].Length -gt 12000 -or
        ($service.Contains('private_key_id') -and ($service['private_key_id'] -isnot [string] -or $service['private_key_id'] -cnotmatch '^[a-f0-9]{20,100}$'))) {
        Stop-Setup 'FCM sender credentials must belong to the same Firebase project and use the fixed Google OAuth endpoint. Details suppressed.'
    }
    # Compile a fixed, credential-free helper in memory. PowerShell 7.2 cannot
    # invoke the ReadOnlySpan overload directly, so the helper validates the real
    # RSA private key without a subprocess, arguments, temporary file or output.
    if (-not ('AscendAvoid.OwnerMonitorNativeKeyValidation' -as [type])) {
        Add-Type -TypeDefinition @'
namespace AscendAvoid {
    public static class OwnerMonitorNativeKeyValidation {
        public static bool Valid(string pem) {
            try {
                using (var rsa = System.Security.Cryptography.RSA.Create()) {
                    rsa.ImportFromPem(pem);
                    if (rsa.KeySize < 2048) return false;
                    return rsa.SignData(new byte[] { 1 }, System.Security.Cryptography.HashAlgorithmName.SHA256,
                        System.Security.Cryptography.RSASignaturePadding.Pkcs1).Length >= 256;
                }
            } catch { return false; }
        }
    }
}
'@
    }
    if (-not [AscendAvoid.OwnerMonitorNativeKeyValidation]::Valid($service['private_key'])) {
        Stop-Setup 'FCM private key must be a usable RSA private key of at least 2048 bits. No credential contents were printed.'
    }
    # Canonical field order makes formatting-only reruns stable. Keep only sender
    # fields actually consumed by FcmSender; client options never contain the key.
    $androidValue = [ordered]@{
        projectId = $android['projectId']; applicationId = $android['applicationId']; apiKey = $android['apiKey']
        gcmSenderId = $android['gcmSenderId']; packageName = 'io.drewclark.ascendavoid'
    }
    $serviceValue = [ordered]@{
        type = 'service_account'; project_id = $service['project_id']; client_email = $service['client_email']
        private_key = $service['private_key']; token_uri = 'https://oauth2.googleapis.com/token'
    }
    if ($service.Contains('private_key_id')) { $serviceValue['private_key_id'] = $service['private_key_id'] }
    return @{ androidJson = (ConvertTo-Json -InputObject $androidValue -Compress -Depth 4); serviceAccountJson = (ConvertTo-Json -InputObject $serviceValue -Compress -Depth 4) }
}

function New-AppPatch {
    param([System.Collections.IDictionary] $App, [object[]] $ExistingSecrets, [System.Collections.IDictionary] $PrivateConfig,
        [System.Collections.IDictionary] $NativeConfig = $null)
    # ARM PATCH is JSON Merge Patch. Preserve all secret/container array entries;
    # omit other configuration/template properties so they remain untouched.
    $desiredSecrets = [ordered]@{
        'owner-monitor-access-key' = $PrivateConfig['accessKey']
        'owner-monitor-vapid-public-key' = $PrivateConfig['publicKey']
        'owner-monitor-vapid-private-key' = $PrivateConfig['privateKey']
    }
    if ($null -ne $NativeConfig) {
        $desiredSecrets['owner-monitor-fcm-android-config'] = $NativeConfig['androidJson']
        $desiredSecrets['owner-monitor-fcm-service-account'] = $NativeConfig['serviceAccountJson']
    }
    $secretMap = [ordered]@{}
    foreach ($secret in $ExistingSecrets) {
        if (-not $secret -or -not $secret['name']) { Stop-Setup 'The app returned an incomplete secret list; refusing to replace its secret array.' }
        $entry = @{ name = $secret['name'] }
        if ($secret['keyVaultUrl']) {
            $entry['keyVaultUrl'] = $secret['keyVaultUrl']
            if ($secret['identity']) { $entry['identity'] = $secret['identity'] }
        }
        elseif ($secret.Contains('value') -and $null -ne $secret['value']) { $entry['value'] = $secret['value'] }
        else { Stop-Setup 'A current secret value was not returned; refusing to risk replacing unrelated credentials.' }
        if ($secretMap.Contains($entry['name'])) { Stop-Setup 'Duplicate existing secret names require manual review.' }
        $secretMap[$entry['name']] = $entry
    }
    foreach ($reference in @($App['properties']['configuration']['secrets'])) {
        if (-not $reference) { continue }
        if (-not $secretMap.Contains($reference['name'])) {
            Stop-Setup 'The current app secret references and private secret list disagree; retry after checking concurrent changes.'
        }
    }
    $secretsChanged = $false
    foreach ($name in $desiredSecrets.Keys) {
        if ($secretMap.Contains($name)) {
            if ($secretMap[$name]['keyVaultUrl'] -or $secretMap[$name]['value'] -cne $desiredSecrets[$name]) {
                Stop-Setup 'An owner secret differs from the supplied private file. Refusing implicit credential rotation or replacement of a Key Vault reference.'
            }
        }
        else {
            $secretMap[$name] = @{ name = $name; value = $desiredSecrets[$name] }
            $secretsChanged = $true
        }
    }
    $desiredEnv = [ordered]@{
        OWNER_ACCESS_KEY = @{ name = 'OWNER_ACCESS_KEY'; secretRef = 'owner-monitor-access-key' }
        OWNER_PUSH_PUBLIC_KEY = @{ name = 'OWNER_PUSH_PUBLIC_KEY'; secretRef = 'owner-monitor-vapid-public-key' }
        OWNER_PUSH_PRIVATE_KEY = @{ name = 'OWNER_PUSH_PRIVATE_KEY'; secretRef = 'owner-monitor-vapid-private-key' }
        OWNER_PUBLIC_ORIGIN = @{ name = 'OWNER_PUBLIC_ORIGIN'; value = 'https://ascendavoid.com' }
        OWNER_PUSH_SUBJECT = @{ name = 'OWNER_PUSH_SUBJECT'; value = 'https://ascendavoid.com/privacy-policy.html' }
        OWNER_BLOB_URL = @{ name = 'OWNER_BLOB_URL'; value = $script:blobUrl }
    }
    if ($null -ne $NativeConfig) {
        $desiredEnv['OWNER_FCM_ANDROID_CONFIG_JSON'] = @{ name = 'OWNER_FCM_ANDROID_CONFIG_JSON'; secretRef = 'owner-monitor-fcm-android-config' }
        $desiredEnv['OWNER_FCM_SERVICE_ACCOUNT_JSON'] = @{ name = 'OWNER_FCM_SERVICE_ACCOUNT_JSON'; secretRef = 'owner-monitor-fcm-service-account' }
    }
    $game = Get-GameContainer $App
    $environment = [Collections.Generic.List[object]]::new()
    $seen = @{}
    foreach ($entry in @($game['env'])) {
        if (-not $entry) { continue }
        $name = $entry['name']
        if ($seen.ContainsKey($name)) { Stop-Setup 'Duplicate existing environment variable names require manual review.' }
        $seen[$name] = $true
        if ($desiredEnv.Contains($name)) {
            $expected = $desiredEnv[$name]
            if ($name -cne $expected['name']) {
                Stop-Setup 'An owner environment name has noncanonical letter case. Review it before setup; the Linux application requires the exact uppercase names.'
            }
            # Azure may return an empty placeholder for the unused value/ref
            # alongside an otherwise identical setting. Treat only null/empty
            # as absent; never accept a second nonempty credential/value.
            $referenceMatches = if ($expected.Contains('secretRef')) {
                $entry['secretRef'] -ceq $expected['secretRef']
            } else { $null -eq $entry['secretRef'] -or $entry['secretRef'] -ceq '' }
            $valueMatches = if ($expected.Contains('value')) {
                $entry['value'] -ceq $expected['value']
            } else { $null -eq $entry['value'] -or $entry['value'] -ceq '' }
            if (-not $referenceMatches -or -not $valueMatches) {
                Stop-Setup 'An existing OWNER_ setting differs from this plan. Refusing to redirect history or overwrite owner configuration.'
            }
        }
        elseif ($name -ceq 'OWNER_DATA_FILE' -and ($entry['value'] -or $entry['secretRef'])) {
            Stop-Setup 'OWNER_DATA_FILE is configured on the production app; review and remove that local-only setting separately.'
        }
        $environment.Add($entry)
    }
    $envChanged = $false
    foreach ($name in $desiredEnv.Keys) {
        if (-not $seen.ContainsKey($name)) { $environment.Add($desiredEnv[$name]); $envChanged = $true }
    }
    $patch = @{ location = $App['location']; properties = @{} }
    if ($secretsChanged) { $patch['properties']['configuration'] = @{ secrets = @($secretMap.Values) } }
    if ($envChanged) {
        $game['env'] = $environment.ToArray()
        $suffix = 'monitor-' + [DateTime]::UtcNow.ToString('yyyyMMddHHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 6)
        $patch['properties']['template'] = @{ containers = @($App['properties']['template']['containers']); revisionSuffix = $suffix }
    }
    return @{ Body = $patch; Changed = ($secretsChanged -or $envChanged); RevisionChanged = $envChanged }
}

function Wait-App {
    for ($attempt = 0; $attempt -lt 180; $attempt++) {
        $reply = Get-App
        $state = $reply.Data['properties']['provisioningState']
        if ($state -ieq 'Succeeded') { return $reply }
        if ($state -in @('Failed', 'Canceled')) { Stop-Setup 'Container App update failed; inspect Azure status without exporting secret payloads.' }
        Start-Sleep -Seconds 5
    }
    Stop-Setup 'Container App update timed out. Check its status before rerunning; do not delete resources or history.'
}

$script:armClient = $null
$privateConfig = $null
$nativeConfig = $null
$tokenReply = $null
try {
    if ($SubscriptionId -eq [guid]::Empty -or -not $StorageAccountName) { Stop-Setup 'Apply requires an explicit SubscriptionId and globally unique StorageAccountName.' }
    if ($AndroidConfigPath -or $FcmServiceAccountPath) {
        $nativeConfig = Read-NativeConfiguration $AndroidConfigPath $FcmServiceAccountPath
    }
    $script:appId = "/subscriptions/$SubscriptionId/resourceGroups/$resourceGroup/providers/Microsoft.App/containerApps/$appName"
    $storageId = "/subscriptions/$SubscriptionId/resourceGroups/$resourceGroup/providers/Microsoft.Storage/storageAccounts/$StorageAccountName"
    $containerId = "$storageId/blobServices/default/containers/$blobContainer"
    $script:blobUrl = "https://$StorageAccountName.blob.core.windows.net/$blobContainer/$blobName"
    try {
        $file = Get-Item -LiteralPath $ConfigPath
        if ($file.PSIsContainer -or $file.Length -gt 16KB) { Stop-Setup 'Private config must be the small JSON file produced by owner-monitor-config.mjs.' }
        $privateConfig = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($file.FullName)) -AsHashtable
    }
    catch { Stop-Setup 'Could not read the private owner configuration. Generate it with scripts/owner-monitor-config.mjs; never paste keys into the command.' }
    if ($privateConfig['accessKey'] -cnotmatch '^[a-f0-9]{64}$' -or
        $privateConfig['publicKey'] -cnotmatch '^[A-Za-z0-9_-]{87}$' -or
        $privateConfig['privateKey'] -cnotmatch '^[A-Za-z0-9_-]{43}$') {
        Stop-Setup 'Private config format is invalid. Use the original generator output; do not replace an existing VAPID pair.'
    }
    # With multiple Azure CLI installs, Get-Command can return several matches.
    # The invocation operator needs one executable, in normal PATH precedence.
    $az = Get-Command az -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $az) { Stop-Setup 'Azure CLI is required for Apply. Sign in with az login separately.' }
    # Only a token request goes through CLI. Secret bodies never enter CLI args,
    # command history or az --debug logs; all ARM payloads stay inside HttpClient.
    try {
        $tokenOutput = & $az.Source account get-access-token --resource https://management.azure.com/ --subscription $SubscriptionId.ToString() --output json --only-show-errors 2>$null
        if ($LASTEXITCODE -ne 0) { Stop-Setup 'Azure login/token retrieval failed. Check az login and the explicit subscription separately.' }
        $tokenReply = ConvertFrom-Json -InputObject ($tokenOutput -join "`n") -AsHashtable
        $tokenOutput = $null
        if (-not $tokenReply['accessToken'] -or $tokenReply['subscription'] -ine $SubscriptionId.ToString()) { Stop-Setup 'Azure CLI returned no valid token for the explicit subscription.' }
    }
    catch { Stop-Setup 'Azure login/token retrieval failed. No raw token output was printed.' }
    $handler = [System.Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $script:armClient = [System.Net.Http.HttpClient]::new($handler)
    $script:armClient.Timeout = [TimeSpan]::FromSeconds(60)
    $script:armClient.DefaultRequestHeaders.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $tokenReply['accessToken'])
    $tokenReply = $null

    # Preflight is read-only, including listSecrets (a POST with no state change).
    # Detect existing configuration conflicts before creating a billable account.
    $appReply = Get-App
    Assert-App $appReply.Data
    $existingSecrets = Get-Secrets
    $preflightPatch = New-AppPatch $appReply.Data $existingSecrets $privateConfig $nativeConfig
    $preflightPatch = $null
    $existingSecrets = $null
    $storageReply = Invoke-Arm GET "$storageId`?api-version=$storageApi" 'Read proposed dedicated storage' -AllowNotFound
    if ($storageReply) { Assert-Storage $storageReply.Data }
    else {
        $availability = Invoke-Arm POST "/subscriptions/$SubscriptionId/providers/Microsoft.Storage/checkNameAvailability?api-version=$storageApi" 'Check storage name availability' @{ name = $StorageAccountName; type = 'Microsoft.Storage/storageAccounts' }
        if ($availability.Data['nameAvailable'] -ne $true) { Stop-Setup 'The proposed storage name is unavailable. Choose another globally unique name before applying.' }
    }
    $containerReply = if ($storageReply) { Invoke-Arm GET "$containerId`?api-version=$storageApi" 'Read monitor container' -AllowNotFound } else { $null }
    if ($containerReply -and $containerReply.Data['properties']['publicAccess'] -cne 'None') {
        Stop-Setup 'Existing monitor container is not private. Review its access settings separately.'
    }
    if (-not $PSCmdlet.ShouldProcess("$resourceGroup / $appName / $StorageAccountName", 'Apply approved owner-monitor storage, managed identity, container-scoped RBAC and app settings (new usage charges may apply)')) { return }

    if (-not $storageReply) {
        Write-Output 'Creating the approved dedicated Hot/LRS storage account.'
        $body = @{
            location = $location; kind = 'StorageV2'; sku = @{ name = 'Standard_LRS' }
            tags = @{ purpose = 'ascend-avoid-player-monitor'; containerAppId = $script:appId }
            properties = @{
                accessTier = 'Hot'; allowBlobPublicAccess = $false; allowSharedKeyAccess = $false
                supportsHttpsTrafficOnly = $true; minimumTlsVersion = 'TLS1_2'
                defaultToOAuthAuthentication = $true; publicNetworkAccess = 'Enabled'
            }
        }
        $null = Invoke-Arm PUT "$storageId`?api-version=$storageApi" 'Create dedicated monitor storage' $body
        for ($attempt = 0; $attempt -lt 60; $attempt++) {
            $storageReply = Invoke-Arm GET "$storageId`?api-version=$storageApi" 'Wait for storage provisioning'
            $state = $storageReply.Data['properties']['provisioningState']
            if ($state -ieq 'Succeeded') { break }
            if ($state -in @('Failed', 'Canceled')) { Stop-Setup 'Storage provisioning failed. Inspect the resource before rerunning.' }
            Start-Sleep -Seconds 5
        }
        Assert-Storage $storageReply.Data
    }
    if (-not $containerReply) {
        $null = Invoke-Arm PUT "$containerId`?api-version=$storageApi" 'Create private monitor container' @{ properties = @{ publicAccess = 'None' } }
    }

    $appReply = Get-App
    Assert-App $appReply.Data
    $identity = $appReply.Data['identity'] ?? @{}
    if (-not $identity['principalId']) {
        $userAssigned = $identity['userAssignedIdentities'] ?? @{}
        $preservedIdentities = @{}
        foreach ($id in $userAssigned.Keys) { $preservedIdentities[$id] = @{} }
        $identityBody = @{ type = if ($preservedIdentities.Count) { 'SystemAssigned, UserAssigned' } else { 'SystemAssigned' } }
        if ($preservedIdentities.Count) { $identityBody['userAssignedIdentities'] = $preservedIdentities }
        $null = Invoke-Arm PATCH "$script:appId`?api-version=$appApi" 'Enable the app system identity' @{ location = $appReply.Data['location']; identity = $identityBody } -ETag $appReply.ETag
        $appReply = Wait-App
        $identity = $appReply.Data['identity'] ?? @{}
        if (-not $identity['principalId']) { Stop-Setup 'System identity is not available yet. Wait for Azure propagation and rerun the same setup.' }
    }
    $principalId = [string]$identity['principalId']
    $roleDefinitionId = "/subscriptions/$SubscriptionId/providers/Microsoft.Authorization/roleDefinitions/$roleGuid"
    $assignmentPath = "$containerId/providers/Microsoft.Authorization/roleAssignments"
    $nextPath = "$assignmentPath`?api-version=$roleApi"
    $hasGrant = $false
    while ($nextPath) {
        $assignments = Invoke-Arm GET $nextPath 'Read container-scoped role assignments'
        foreach ($assignment in @($assignments.Data['value'])) {
            $properties = $assignment['properties']
            if ($properties['principalId'] -ieq $principalId -and $properties['roleDefinitionId'] -ieq $roleDefinitionId -and $properties['scope'] -ieq $containerId) { $hasGrant = $true }
        }
        $nextPath = [string]$assignments.Data['nextLink']
    }
    if (-not $hasGrant) {
        $hashInput = "$containerId|$principalId|$roleGuid".ToLowerInvariant()
        $hash = [Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($hashInput))
        $assignmentId = ([guid]([Convert]::ToHexString($hash).Substring(0, 32))).ToString()
        $null = Invoke-Arm PUT "$assignmentPath/$assignmentId`?api-version=$roleApi" 'Grant app access only to its monitor container' @{ properties = @{ principalId = $principalId; principalType = 'ServicePrincipal'; roleDefinitionId = $roleDefinitionId } }
    }

    # Refresh just before the array merge. Do not run concurrently with a deploy.
    $appReply = Get-App
    Assert-App $appReply.Data
    $existingSecrets = Get-Secrets
    $patch = New-AppPatch $appReply.Data $existingSecrets $privateConfig $nativeConfig
    if ($patch.Changed) {
        Write-Output 'Merging owner secrets and game-container settings; waiting for Azure provisioning.'
        $null = Invoke-Arm PATCH "$script:appId`?api-version=$appApi" 'Configure owner monitor privately' $patch.Body -ETag $appReply.ETag
        $appReply = Wait-App
        Assert-App $appReply.Data
        $verification = New-AppPatch $appReply.Data (Get-Secrets) $privateConfig $nativeConfig
        if ($verification.Changed) { Stop-Setup 'Azure did not retain every owner setting. Review the app before rerunning.' }
        $verification = $null
    }
    else { Write-Output 'Owner settings already match; no app revision update was needed.' }
    Write-Output "Configured private store: $script:blobUrl"
    Write-Output "App identity role scope: $containerId"
    Write-Output 'Azure configuration completed. Role propagation, the released app image, durable read/write, owner login and a real authorized-device delivery still require verification.'
}
catch {
    # Never relay untrusted Azure bodies, JSON parsing errors or command output.
    $safe = if ($_.Exception.Data.Contains('OwnerMonitorSafe')) { $_.Exception.Message } else { 'Unexpected setup failure; details suppressed to protect credentials. Review the script and Azure resource status privately.' }
    throw [InvalidOperationException]::new("$safe Existing resources/history were not automatically rolled back or deleted. Rerun the same parameters after review.")
}
finally {
    $privateConfig = $null
    $nativeConfig = $null
    $existingSecrets = $null
    $patch = $null
    $tokenReply = $null
    $tokenOutput = $null
    if ($script:armClient) { $script:armClient.Dispose(); $script:armClient = $null }
}
