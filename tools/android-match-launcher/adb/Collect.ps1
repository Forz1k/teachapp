param([string]$Serial,[string]$Output = (Join-Path $PWD ('launcher-qa-' + (Get-Date -Format yyyyMMdd-HHmmss))),[switch]$Screenshot)
. "$PSScriptRoot\Common.ps1"
Select-Device $Serial
New-Item -ItemType Directory -Path $Output -ErrorAction Stop | Out-Null
Invoke-Adb shell dumpsys package $script:Pkg | Select-String 'versionName=|versionCode=' | Out-File "$Output\version.txt"
Invoke-Adb shell dumpsys meminfo $script:Pkg | Out-File "$Output\memory.txt"
Invoke-Adb shell dumpsys cpuinfo | Select-String -SimpleMatch $script:Pkg | Out-File "$Output\cpu.txt"
Invoke-Adb shell getprop ro.product.model | Out-File "$Output\model.txt"
Invoke-Adb shell getprop ro.build.version.release | Out-File "$Output\android.txt"
Invoke-Adb shell dumpsys battery | Out-File "$Output\battery.txt"
if ($Screenshot) {
    # Old Windows PowerShell may corrupt binary stdout; use adb pull.
    $remote = '/sdcard/teachapp-launcher-' + [guid]::NewGuid().ToString('N') + '.png'
    try {
        Invoke-Adb shell screencap -p $remote
        Invoke-Adb pull $remote "$Output\screen.png"
    } finally { Invoke-Adb shell rm $remote }
}
Write-Host 'Local diagnostics only. Review before sharing.'
