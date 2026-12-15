# Native alpha branch

See [NATIVE-ALPHA.md](NATIVE-ALPHA.md) for the current package, limitations and installation. The Foundation instructions below describe the previous candidate; do not install it as an update.

# TeachApp Match Launcher · 0.1.0 Foundation

Standalone Java/Android Views project. No match engine, DB migration, web code or cloud changes. This is a Foundation QA candidate, not V1.0. Minimum API 19, compile SDK 35, target SDK 35 (modern OS visual/behavior review required), AGP 8.7.3, Gradle 8.9, JDK 17. No external runtime dependencies or permissions. The independent namespace is ru.myteachapp.matchlauncher.

## Build
Install JDK 17, Android SDK platform 35 and build-tools 35.0.0, Gradle 8.9. From this directory:
    gradle --no-daemon :app:lintDebug :app:assembleDebug
Debug APK: app/build/outputs/apk/debug/app-debug.apk.
Verify with SDK apksigner verify --min-sdk-version 19 --verbose app-debug.apk and aapt dump badging.
A CI artifact includes SHA-256, package details, signature report, and standalone source ZIP. CI debug keys are ephemeral: do not assume artifacts from separate runs can update each other. For persistent QA installation use the same local debug keystore across builds; before any release create a dedicated signing process, never commit keys. Do not remove installed data to force an update.

## Implemented
HOME + normal launcher activity, landscape layout, optional immersive mode with persistent setting, device/Chrome and battery status, clock, manual Chrome launch, Android settings, HOME settings with OS fallback, and launch of another enabled HOME activity. UI uses Coach Studio palette and existing TeachApp icon. No boot receiver, background polling, root, system modifications or automatic browser launches. Home after boot is managed by Android if selected.

## Huawei installation (Windows)
Use a fresh device with no production credentials/data. Extract the CI APK and run:
    powershell -ExecutionPolicy Bypass -File .\adb\Install.ps1 -Apk .\TeachApp-Match-Launcher-0.1.0-debug.apk
On first launch verify ordinary opening, exit to Android, toggling fullscreen, and actual Chrome version. Only then press Home and choose TeachApp temporarily; test return to EMUI before choosing Always. EMUI may manage default launchers in Settings > Manage apps > Default app settings. Test physical reboot separately. The app cannot control Chrome fullscreen or its process.

## Recovery
Inside app: choose other HOME (temporary launch, does not change default), then choose HOME settings; if unavailable open application details and clear defaults. Press Home and select EMUI. System navigation bars remain available via swipe. No PIN, kiosk, boot lock or device admin.
If the screen is unusable, run adb/Recovery.ps1 (opens app info using ADB). To remove only this launcher, run with -Uninstall after reading confirmation. No stock launcher or system packages are modified. ADB must already be authorized.

## Acceptance and risks
On the actual API 19 device: clean install, ordinary launch, 1024x600 screenshot, Home selection, Home from Chrome, screen rotation/immersive toggle, no Chrome, missing settings action, battery unplug/plug, restart, reboot, EMUI recovery, uninstall. Run adb/Collect.ps1 for PSS/CPU/version and optional screenshot. No log upload; inspect locally. Measure 20 cold launches and PSS on Huawei, not from APK size. No claim of physical verification, memory or latency targets before testing.

Web Legacy branch experiment/legacy-chrome81 has isolated Chrome 81 transpilation but no verified production match route or scoped authorization yet. V0.1 opens the installed Chrome, not a fictional LIVE URL. V0.2 is the premium complete home UI; V0.3 is the configured verified Match Gateway. No match actions or actual student data in this app. Native terminal integration, cloud checks, Wi-Fi repair, match keep-awake and signed update mechanism are later stages.
