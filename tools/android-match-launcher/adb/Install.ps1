param([Parameter(Mandatory=$true)][string]$Apk,[string]$Serial)
. "$PSScriptRoot\Common.ps1"
Select-Device $Serial
$path = (Resolve-Path -LiteralPath $Apk).Path
if ([IO.Path]::GetExtension($path) -ne '.apk') { throw 'Expected APK' }
Get-FileHash -Algorithm SHA256 -LiteralPath $path | Format-List
# Only install the launcher APK: require aapt or SDK aapt on PATH.
if (-not (Get-Command aapt -ErrorAction SilentlyContinue)) { throw 'Add Android SDK build-tools (aapt) to PATH' }
$badging = & aapt dump badging $path
if ($LASTEXITCODE -ne 0 -or -not ($badging -match "^package: name='$script:Pkg'")) { throw 'Unexpected APK package' }
if ((Read-Host 'Type INSTALL to install/update this launcher') -cne 'INSTALL') { throw 'Cancelled' }
$result = Invoke-Adb install -r $path
$result
if (-not ($result -match '^Success\s*$')) { throw 'Installation not confirmed' }
Invoke-Adb shell dumpsys package $script:Pkg | Select-String 'versionName=|versionCode='
Invoke-Adb shell am start -W -n "$script:Pkg/ru.myteachapp.matchlauncher.MainActivity"
