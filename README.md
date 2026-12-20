# Open-Generative-Video-Models

A **free, open-source (MIT)** multi-model AI video studio supporting **Seedance 2.6**, **HappyWan Prime**, **Kling 4.5 Preview**, **PixVerse V7**, and **any custom async REST video provider** — powered by **your own custom-named API key environment variables**.

**Zero LTX 2.5** — LTX 2.5 is explicitly excluded from built-in registries, presets, storyboards, and fallbacks, and blocked by both runtime validation and the test suite.

---

## Supported Flagship Models (Dec 2026 API Specs)

| Engine | Vendor | Default Model ID | Max Length | Resolutions | Refs (I / V / A) | Default Env Var (Renameable!) | Auth Header |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Seedance 2.6** | ByteDance · BytePlus ModelArk | `dreamina-seedance-2-6-261215` *(or Flash)* | **30s** | 720p, 1080p, 4K (10-bit) | 30 / 10 / 10 | `ARK_API_KEY` | `Authorization: Bearer` |
| **HappyWan Prime** | Alibaba Cloud · Model Studio | `happywan-prime` *(or `happywan` / `happywan-prime-us`)* | **45s** | 480P, 720P, 1080P, 4K HDR | 50 / 10 / 10 | `DASHSCOPE_API_KEY` | `Authorization: Bearer` + `X-DashScope-Async: enable` |
| **Kling 4.5 Preview** | Kuaishou · Kling AI | `kling-4.5-preview` | **45s** | 480p Draft, 1080p Final | 2 / 0 / 0 | `KLING_API_KEY` | `Authorization: Bearer` |
| **PixVerse V7** | AISphere · PixVerse OpenAPI | `v7` | **60s** | 480p, 720p, 1080p, `2k` | 30 / 5 / 5 | `PIXVERSE_API_KEY` | `API-KEY` + fresh UUID v4 `Ai-trace-id` |
| **Custom Providers** | Bring Your Own Gateway | Any | Configurable | 480p–4K | Configurable | **Whatever you name it** | Bearer / Raw / Custom prefix |

### Model-Specific Guardrails Built In
- **Seedance 2.6**: Auto-upgrades discontinued `480p` → `720p` with a warning; forces `ratio = "adaptive"` for first-frame / first+last-frame I2V; supports optional Flash tier (`dreamina-seedance-2-6-flash-261215`).
- **HappyWan Prime**: Interpolates your Alibaba Model Studio `{WorkspaceId}` & region (`ap-southeast-1`, `us-east-1`, `cn-beijing`); always sends `X-DashScope-Async: enable`; enforces `mp4` at 4K, HDR only at 4K, `UHD`/`DCI` only at 4K, `edit` (`duration=-1`, `ratio=adaptive`), and blocks mixing `first_frame`/`last_frame` with `reference_*` media.
- **Kling 4.5 Preview**: Auto-maps `720p` → `1080p` with warning; live weighted prompt meter (`E/52000 + N/22000 ≤ 1`); supports the two-step **480p Draft → 1080p Final Cut** workflow (`POST /draft-to-video/kling-4.5-preview`, 14-day promotion window).
- **PixVerse V7**: Sends a **fresh UUID v4 `Ai-trace-id`** on every create and poll request; maps `4k` → lowercase `"2k"`; interactive **`[0.1s]` timestamp cue pills**; transparent rounded `reference_video` duration billing estimator; handles status codes `1` (done), `5` (generating), `7` (moderation), and `8` (failed).

---

## Bring Your Own API Key Naming (Key Vault)

You are never locked into hardcoded environment variable names:
1. Open **Key Vault** in the app.
2. Rename any model's env var (e.g., `ARK_API_KEY` → `MY_SEEDANCE_TOKEN`, `KLING_API_KEY` → `STUDIO_KLING_KEY`).
   - Safe `UPPER_SNAKE_CASE` validation blocks reserved system env vars (`PATH`, `NODE_OPTIONS`, `GITHUB_TOKEN`, etc.).
3. Set your custom model ID, region, Workspace ID (for HappyWan Prime), base URL, or auth header.
4. Click **Download `.env.example`** — dynamically generated using your exact variable names!
5. Or use the **Optional Session-Only Key** field (held strictly in server RAM, cleared on restart, never written to disk, and never echoed back to the browser).
6. Click **Add Custom Provider** to connect any other async REST video model with custom JSON dot-path mappings.

---

## Try Immediately Without Paid Keys

- **Live Request Inspector**: Inspect the exact HTTP method, endpoint URL, headers (referencing `${YOUR_ENV_VAR}` — never raw secrets), JSON payload, and copy-ready `curl` command.
- **Simulated Demo Mode**: Clearly labeled `SIMULATED DEMO` mode runs the full workflow locally and renders a real playable/downloadable `.webm` animation preview via HTML5 Canvas + `MediaRecorder` reflecting your aspect ratio, duration pacing, PixVerse `[0.0s]` timestamp cues, and Kling 4.5 **Draft → 1080p Final Cut** promotion flow.

---

## Quick Start

```bash
npm install
cp .env.example .env   # add your own API keys (or use your custom env var names)
npm run dev            # starts API (:8787) + Vite Studio UI (:5173)
```

### Scripts

```bash
npm run dev        # Run Express API + Vite dev server concurrently
npm run build      # Build frontend (dist/) and server (dist-server/)
npm start          # Serve production build + API on PORT (default 8787)
npm run typecheck  # TypeScript strict check for client, shared, and server
npm test           # Run built-in Node test suite (adapters, coercion, custom keys, zero LTX 2.5)
```

---

## Desktop (`.exe`) & Android (`.apk`) Launch Releases

Automated GitHub Actions builds (`.github/workflows/release.yml`) publish **Windows `.exe`** and **Android `.apk`** releases directly from branch **`arena/6f2557f0-open-generative-video-models`** (and `main` / `v*` tags):

- **Windows Installer:** `OpenVideoStudio-Setup-1.0.0-x64.exe` (Electron + embedded Express BYOK backend)
- **Windows Portable:** `OpenVideoStudio-Portable-1.0.0-x64.exe` (single-file zero-install desktop executable — reads `.env` from the executable folder or user data directory)
- **Android APK:** `OpenVideoStudio-1.0.0-android.apk` (Capacitor Android app with `CapacitorHttp` — runs **standalone on-device** out of the box OR connects to your own self-hosted server URL in Key Vault)

### Building Locally

```bash
# Regenerate studio icons (build/icon.png + Android mipmaps)
npm run icons

# Sync web assets into Android project (build APK in Android Studio or ./gradlew assembleDebug)
npm run cap:sync

# Package Windows EXE (NSIS installer + portable)
npm run dist:win
```

---

## Security & Local Storage

- `.env`, `.env.local`, and `data/` (`config.json`, `jobs.json`, `storyboards.json`) are **gitignored**.
- Raw API keys are resolved server-side from `process.env[customEnvVarName]` (or RAM-only session keys) and are **never returned** in GET responses, logs, or cURL previews.
- Licensed under the **MIT License**.
