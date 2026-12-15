param([string]$Serial,[switch]$Uninstall)
. "$PSScriptRoot\Common.ps1"
Select-Device $Serial
if ($Uninstall) {
    if ((Read-Host "Type REMOVE to uninstall only $script:Pkg") -cne 'REMOVE') { throw 'Cancelled' }
    $result = Invoke-Adb uninstall $script:Pkg
    $result
    if (-not ($result -match '^Success\s*$')) { throw 'Uninstall not confirmed' }
    Invoke-Adb shell input keyevent 3
} else {
    Invoke-Adb shell am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d "package:$script:Pkg"
    Write-Host 'Clear defaults in app info, press Home, select EMUI. If unavailable, use -Uninstall.'
}
