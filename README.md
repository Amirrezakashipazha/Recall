# Recall

**Take the screenshot. Recall handles the rest.**

Recall is a zero-input screenshot intelligence app. You never open it to add
something. You take a screenshot the way you already do, and Recall discovers it,
understands it, works out why you probably took it, files it, and — only when it
genuinely matters — tells you.

```
User takes a normal screenshot
        ↓
Recall discovers it            (native MediaStore / PhotoKit observer)
        ↓
Privacy pre-check              (on device, before anything is uploaded)
        ↓
AI analyses it                 (mock by default, real vision model when configured)
        ↓
Categorised + intent inferred
        ↓
Saved locally, synced later
        ↓
Suggested action, and a notification only if it's time-sensitive
```

There is no "Add screenshot" button, no picker, no share sheet. Those are
fallbacks this project deliberately does not ship.

---

## Requirements

Recall depends on a native module, so **Expo Go will not run it**. You need a
development build.

- Node 20+
- Android: JDK 17 and the Android SDK
- iOS: macOS with Xcode 15+

## Getting started

```bash
pnpm install

# Build and install a development client, then start Metro against it
npx expo run:android
npx expo run:ios
```

After the first build, `pnpm start` is enough for day-to-day work — it starts
Metro with `--dev-client`.

> This project uses **pnpm**. `.npmrc` sets `node-linker=hoisted` because
> Metro's resolver and Expo's autolinking walk `node_modules` directly and do
> not follow pnpm's default symlinked store. Do not remove that line.

On a fresh checkout there is nothing to configure: the analyzer defaults to a
**mock** that never touches the network, so the end-to-end flow can be
demonstrated immediately.

### Proving the zero-input flow

1. Launch Recall and complete onboarding, granting **full** photo access.
2. Leave the app — go to the home screen, a browser, anywhere.
3. Take a screenshot the normal way.
4. Re-open Recall.

The screenshot is already on Home under *Recently organised*, with a title, a
category and — where it applies — a suggested action. You never picked it.

On Android it is usually already there before you re-open the app, because the
`ContentObserver` fires while Recall is still alive. On iOS the discovery
happens the moment the app becomes active again — see *iOS reality check* below.

---

## Architecture

```
modules/screenshot-monitor/     Expo native module — the only native code
  src/                          TypeScript API
  android/ …/*.kt               MediaStore + ContentObserver detector
  ios/*.swift                   PhotoKit detector

src/
  app/                          Expo Router routes
    (tabs)/                     Home · Library · Inbox · Search · Settings
    screenshot/[id].tsx         Detail
    collection/[category].tsx   Smart collection
    onboarding/                 5-step first run
  components/                   UI, all styled with NativeWind
  services/
    ai/                         Analyzer abstraction: mock + vision
    database/                   SQLite schema and repositories
    screenshots/                Permissions, monitor, queue, pipeline
    privacy/                    On-device sensitive-content scanner
    notifications/              What is worth interrupting for
    sync/                       Optional Supabase mirror
  store/                        Zustand: settings + library read model
  types/                        Domain types

supabase/
  functions/analyze-screenshot/ The only place a model API key exists
  migrations/                   Table + row-level security
```

### The native module

`modules/screenshot-monitor` exposes one small API:

```ts
ScreenshotMonitor.addListener('onScreenshotDetected', (asset) => queue.enqueue(asset));
await ScreenshotMonitor.getRecentUnprocessedScreenshots(40); // catch-up
await ScreenshotMonitor.markProcessed(asset.id);
```

**Android** watches `MediaStore.Images` with a `ContentObserver` and classifies
new images conservatively — a plain photo must never be mistaken for a
screenshot. The signals, strongest first: the system `RELATIVE_PATH`, a
screenshot album name (including localised ones like `스크린샷` and
`Capturas de pantalla`), the file name, and finally an exactly screen-sized PNG
outside the camera folder. A `SharedPreferences` ledger records the last
processed MediaStore id and timestamp, so a catch-up scan can replay everything
missed while the process was dead.

**iOS** identifies screenshots by PhotoKit's own `photoScreenshot` media
subtype — never by file name — via the system Screenshots smart album, with the
subtype flag as a fallback. Processed asset identifiers live in `UserDefaults`.

### iOS reality check

iOS does not let a React Native app stay alive in the background, and Recall
does not pretend otherwise. Instead it takes every execution window iOS actually
offers: the screenshot notification while the app is running, PhotoKit change
callbacks, a catch-up sweep on every foreground, and a registered background
task the system runs when it feels like it.

The product promise still holds — **the user never selects a screenshot** — but
on iOS the analysis may land when the app is next opened rather than instantly.

### The processing queue

The queue is persisted in SQLite, not held in memory, because Android kills the
app routinely and iOS suspends it without warning. A screenshot that was
mid-analysis when that happened is still queued on the next launch. Failures
back off (30s → 2m → 8m → 32m) and jobs stranded in `processing` by a process
kill are automatically requeued.

Nothing is ever lost to a bad network: the screenshot is recorded locally first,
and analysis is a separate, retryable step.

### Duplicate protection

Two layers. The platform asset id stops the same screenshot being re-detected;
a SHA-256 of the compressed image stops the same picture being analysed twice
under a new id.

---

## Connecting the real analyzer

The mock analyzer is the default. To use a real vision model:

```bash
supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
supabase functions deploy analyze-screenshot
```

Then set the endpoint in `.env` (see `.env.example`):

```
EXPO_PUBLIC_RECALL_ANALYSIS_URL=https://<project>.functions.supabase.co/analyze-screenshot
```

**The model key never goes in the app.** Every `EXPO_PUBLIC_*` value is embedded
in the bundle and readable by anyone who unzips the APK, so the model call
happens in the edge function. The client sends a downscaled JPEG and gets
schema-validated JSON back; the response is normalised again on device so a
malformed analysis can never reach the database.

Optional metadata backup:

```
EXPO_PUBLIC_SUPABASE_URL=...
EXPO_PUBLIC_SUPABASE_ANON_KEY=...
```

Sync is one-directional and strictly optional — the local database is the source
of truth, and only derived text and analysis are mirrored. **Screenshot images
are never uploaded to Supabase.**

---

## Privacy

Before anything leaves the device, every screenshot goes through
`services/privacy/privacyScanner.ts`, which looks for passwords, one-time codes,
recovery phrases, card and bank details, identity documents and medical records.
Anything it flags is stored locally, marked *Kept private*, and never sent for
analysis — its thumbnail is not even rendered.

**Known limitation, stated plainly:** the shipped scanner is a heuristic that can
only read file and album names, because there is no on-device text recognition
in this build. It therefore reports `unknown` rather than `safe` for screenshots
it cannot actually inspect, and it will miss a password that only exists in
pixels. The `LocalTextExtractor` interface in the same file is the seam for a
real fix — an ML Kit (Android) / Vision framework (iOS) native module. Until
that lands, treat sensitive-content protection as partial, not a guarantee.

---

## Notifications

Recall interrupts rarely: at most a handful a day, never twice within 20
minutes, and only for things that are time-bound. "Saved Sony WH-1000XM6 to
Shopping" is not worth a notification; "Flight tomorrow at 8:35 AM" is.

---

## Commands

| Command | What it does |
| --- | --- |
| `pnpm start` | Metro against a development client |
| `pnpm android` / `pnpm ios` | Build and install the dev client |
| `pnpm prebuild` | Regenerate native projects from config |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | Expo lint |
| `eas build --profile apk-arm64 --platform android` | Cloud release APK, arm64 only |

`android/` and `ios/` are generated and git-ignored — configuration lives in
`app.json` and the module folder.
