# STRONGROOM

STRONGROOM is a Windows study app. Open `Strongroom.exe` like any other application. It has a full-size PC interface for focus sessions, subjects, flashcards, study statistics, Windows app blocking, and a local browser guard. The app still works without an account. An optional Cloudflare profile adds online stats, a parent link, ranks, a shared leaderboard, and adult study rooms.

## Install the Windows app

Run `release\Strongroom-Setup-x64.exe` for the branded Windows installer. It creates a Start Menu entry and an uninstall entry in Windows Settings. It also bundles the Chrome extension files. For a portable copy, extract `release\Strongroom-Windows-x64-Cloud.zip` and keep the `web` folder beside the EXE. Setup includes the Microsoft Edge WebView2 Runtime bootstrapper if needed.

Choose your subjects and browser targets, set a timer, lift the safety cover, then hold the seal button. Sessions and receipts are saved locally under `%LOCALAPPDATA%\Strongroom`. Use the header button or F11 for fullscreen; Escape restores the window.

## Block Windows applications

Open **Apps** in the EXE and select **Scan My PC**. STRONGROOM finds open programs, background game processes, Start Menu shortcuts, and registered application paths. Search for a name such as Roblox and press **+ Add**. If scanning misses an app, **Browse for EXE** opens a Windows file picker. The default **Include updated copies** switch matches the EXE name across updated install folders; turn it off to match only the selected file path. Armed apps close when a seal starts and if reopened during it. They can run during a five-minute pass or after the seal ends. The Apps screen also counts blocked attempts. A real blocked-app attempt opens the study intercept screen, where three correct flashcards can grant a pass.

Save any work in selected apps before sealing. The guard asks an app to close, then forces it closed if it stays open; unsaved work in that app can be lost. Native blocking works only in your Windows session while STRONGROOM.exe is running. Closing the window leaves it in the tray by default. Strongroom asks before enabling Windows startup, and both background and startup settings can be changed later. This is an app-level guard, not tamper-proof Windows protection, and it does not require administrator access.

## Turn on browser blocking

The Windows app automatically applies selected website rules during a seal through Windows' per-user proxy settings. Chrome and Edge use these settings by default, so no extension connection is needed for domain blocking. `promise.org` is included under Custom as a first example. If your PC already uses another proxy, the Browser screen shows that conflict; enable **Block entire browsers** there to close Chrome, Edge, Firefox, Brave, Opera, and Vivaldi during a seal. A browser configured to ignore the Windows proxy can bypass website-specific rules. Strongroom removes only its own proxy setting when the seal ends or the app exits.

The companion Chrome extension is optional for Shorts/Reels feed controls and browser use statistics. Setup places its files in `%LOCALAPPDATA%\Programs\Strongroom\web`; Chrome requires you to add it manually. Open **Optional Chrome Feed Controls** in the Browser screen for GUI buttons that open Chrome Extensions and the bundled files. Choose **Load unpacked** in Chrome, then use the extension's one-time connection flow. After pairing, it reconnects automatically. A new fallback code can be generated in the same panel. The extension is not yet published in the Web Store.

Open the extension's STRONGROOM dashboard. Its first screen offers one-click Windows approval and a six-digit fallback code shown on the Windows app's **Browser** screen. Chrome may ask you to allow local access. After connecting, choose **Check Connection** and **Test Blocking** in the extension. Pairing and browser statistics travel only over `127.0.0.1` on this PC. The extension keeps its last rules if the EXE is closed and reconnects after a restart. Reload the extension in Chrome after updating the bundled files.

The **Analytics** tab compares completed study minutes with sampled distraction minutes. The extension samples the foreground Chrome tab about once a minute while the PC is active. The Windows app samples known or selected distracting foreground programs every 30 seconds while it runs in the tray. Both logs stay local. **Audio** offers selected instrumental links on Spotify; Spotify controls playback and Strongroom cannot inspect every recommendation for lyrics.

The **Settings** screen lets you choose a faceplate, display density, theme, and custom instrument-light color. These choices are saved locally.

## Online profile and ranks

The community site is at `https://strongroom-community.mr-sharmaji-personal.workers.dev`. Create a cloud profile there and save the one-time recovery code. In its **Connect** screen, the site can detect the Chrome extension and offer **Connect This Profile to My PC** after the extension is paired with the Windows app. Approve the profile request in Strongroom. Manual device-key entry remains available. Cloud sync stays off until you approve or enter a key. It sends only completed session identifiers, start/end times, planned minutes, and PC-activity-checked minutes. Browser history, blocked application names, website targets, notes, flashcards, and camera data are not uploaded. You can turn off sync in the EXE, revoke device keys on the site, or delete the cloud profile using its recovery code. The Cloudflare database is separate from local study data.

The ranks are Bronze (0h), Copper (5h), Iron (15h), Steel (30h), Titanium (60h), Vanadium (100h), Tungsten (160h), and Chromium (240h). They appear in the EXE's Logbook and on the website. Public leaderboard placement is off until you opt in. Online scores count completed Windows sessions with recent keyboard or mouse activity; idle time does not add to the score. This is an estimate and cannot prove studying or prevent deliberate automation. The site does not detect use of other mobile apps, because no mobile app exists yet.

A student can generate a 10-minute parent invite. The linked parent can view summary study statistics from anywhere. For an under-18 profile, linking a parent enables cloud sync and optional leaderboard placement. Community chat is available only to profiles marked as adults; rooms have no direct messages, block contact details and links, and support report and mute. Parent identity and age are self-declared rather than independently verified. Do not use chat as a substitute for supervised communication.

Browser blocking covers selected sites in the browser where the extension is installed. It also interrupts YouTube Shorts and Instagram Reels and can hide YouTube recommendations during a seal. The Windows Apps guard handles installed desktop programs separately. The current parental lock is an app-level emergency-code flow, not tamper-proof Windows protection. Camera preview does not perform face recognition.

## Subjects and AI

The six starting subjects are Maths, SST, English, Hindi, Science, and Computer Science. SST has History, Civics, Geography, and Economics. Flashcards are editable.

The optional AI card maker is available in the Chrome extension when Chrome's on-device Prompt API is supported. It turns notes into draft flashcards for review. The Windows EXE itself does not yet run an AI model. Chrome may download its model on first use; STRONGROOM does not send notes to a STRONGROOM server.

## Build from source

Install Node.js and the .NET 10 SDK, then run:

```powershell
npm install
powershell -ExecutionPolicy Bypass -File .\scripts\build-desktop.ps1 -ReleaseName Strongroom-Windows-x64-Cloud
```

The script builds the UI, publishes a self-contained Windows x64 EXE, and creates the portable ZIP. Run `powershell -ExecutionPolicy Bypass -File .\scripts\build-installer.ps1` to create Setup and the Chrome extension ZIP. For UI development, `npm run dev` opens a browser preview. The preview does not block websites.

To publish the website after changing it, run `npx wrangler d1 execute strongroom-community --remote --file site/schema.sql --config site/wrangler.jsonc` and `npx wrangler deploy --config site/wrangler.jsonc`. From the `site` directory, omit the `site/` prefixes. The D1 database ID is already configured. Run `node scripts/site-smoke.mjs` against a local `npx wrangler dev --local --port 8791` instance to check the account and sync flows without creating public test profiles.

## Checks

```powershell
npm run build
npm run smoke
npm run extension-smoke
node scripts/site-smoke.mjs
```

The Windows release also has local checks: `Strongroom.exe --bridge-smoke`, `Strongroom.exe --app-catalog-smoke`, and `Strongroom.exe --app-blocker-smoke` (exit code 0 means passed). The blocker check closes only its temporary test app.
