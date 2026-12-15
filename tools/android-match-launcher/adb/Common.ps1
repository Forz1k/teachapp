$ErrorActionPreference = 'Stop'
$script:Pkg = 'ru.myteachapp.matchlauncher'
function Invoke-Adb {
    param([Parameter(ValueFromRemainingArguments=$true)][string[]]$Arguments)
    & adb -s $script:DeviceSerial @Arguments
    if ($LASTEXITCODE -ne 0) { throw "ADB failed ($LASTEXITCODE): $Arguments" }
}
function Select-Device([string]$Serial) {
    if (-not (Get-Command adb -ErrorAction SilentlyContinue)) { throw 'adb not found in PATH' }
    $lines = @(& adb devices)
    if ($LASTEXITCODE -ne 0) { throw 'adb devices failed' }
    $devices = @($lines | Where-Object { $_ -match '^\S+\s+device\s*$' } | ForEach-Object { ($_ -split '\s+')[0] })
    if ($Serial) {
        if ($devices -notcontains $Serial) { throw 'Specified device is offline, absent or unauthorized' }
        $script:DeviceSerial = $Serial
    } elseif ($devices.Count -eq 1) { $script:DeviceSerial = $devices[0] }
    else { throw 'Connect and authorize one device or pass -Serial' }
    $api = (Invoke-Adb shell getprop ro.build.version.sdk | Out-String).Trim()
    if ([int]$api -lt 19) { throw "Android API $api is unsupported" }
    Write-Host "Device $script:DeviceSerial / API $api"
}
