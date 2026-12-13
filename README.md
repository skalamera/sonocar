# SonoCar

**SonoCar** diagnoses car noises by combining on-device audio DSP (FFT frequency spectrum, waveform envelope, rhythmic pulse cadence detection) with multimodal Gemini analysis of both the audio track and video frames.

This repository contains both:
- **Android App** (`/app`) — Kotlin + Jetpack Compose + CameraX + Media3 ExoPlayer (BYOK, encrypted with Android Keystore).
- **Hosted Web PWA** (`/web`) — Next.js App Router + TypeScript + Tailwind CSS + Web Audio API + IndexedDB (hosted server-side `GEMINI_API_KEY` for iPhone/desktop users).

---

## Android App (`/app`)

### Build & Sideload
1. Ensure Android SDK (compileSdk 36) and JDK 17 are installed, and create `local.properties` with `sdk.dir=/path/to/Android/sdk`.
2. Run unit tests and build the APK:
   ```bash
   ./gradlew testDebugUnitTest assembleDebug assembleRelease
   ```
   To sign `release` builds with your own keystore instead of debug signing, place `keystore/sonocar-release.jks` and set `SONOCAR_STORE_PASSWORD` and `SONOCAR_KEY_PASSWORD` (and optionally `SONOCAR_KEY_ALIAS`).
3. Sideload onto an Android device:
   ```bash
   adb install -r app/build/outputs/apk/debug/app-debug.apk
   ```
4. Open **Settings** inside the app and enter a Gemini API key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey).

---

## Web App / PWA (`/web`)

### Local Development
```bash
cd web
pnpm install
GEMINI_API_KEY="your-gemini-api-key" pnpm dev
```

Run tests and production build:
```bash
cd web
pnpm test
pnpm build
```

### Deploy to Vercel
1. Create a Vercel project with **Root Directory** set to `web`.
2. Add the environment variable `GEMINI_API_KEY` in Project Settings.
3. Deploy:
   ```bash
   cd web
   vercel --prod
   ```

Video files stream directly from the browser to Google's resumable Files API endpoint (`uploadUrl` initiated on the server), keeping `GEMINI_API_KEY` server-side while supporting large mobile video clips. Diagnostic history, videos, and vehicle profiles are stored locally in the user's browser (`IndexedDB` + `localStorage`).
