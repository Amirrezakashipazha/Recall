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
On-device OCR                  (PaddleOCR, Persian + English, bundled models)
        ↓
Privacy pre-check              (reads the recognised text, still on device)
        ↓
DateVision analysis            (ONNX NER + deterministic Jalali resolver)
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

On a fresh checkout there is nothing to configure: the analyzer, the OCR models
and the NER model all ship with the build, so the end-to-end flow can be
demonstrated immediately with no key and no network.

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
modules/screenshot-monitor/     Expo native module — screenshot discovery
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
    ai/                         Offline analyzer: OCR → DateVision → resolver
    database/                   SQLite schema and repositories
    screenshots/                Permissions, monitor, queue, pipeline
    privacy/                    On-device sensitive-content scanner
    notifications/              What is worth interrupting for
    sync/                       Optional Supabase mirror
  store/                        Zustand: settings + library read model
  types/                        Domain types

supabase/
  migrations/                   Optional metadata table + row-level security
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

## The analyzer — fully offline

There is no endpoint, no API key and no network path for screenshot analysis.
Everything is compiled or bundled into the app:

| Stage | Engine | Where it comes from |
| --- | --- | --- |
| Text recognition | PaddleOCR PP-OCRv5 `arabic` pack (covers `fa` + `en`) via `react-native-glyph-ocr` | Embedded in the APK/IPA at build time (`embedPacks` in `app.json`); ~12.7 MB, no download at runtime |
| Date/time NER | `assets/ai/datevision.onnx` (1 MB char-level BiGRU) ported from `datevision-v3-auto` | Bundled asset, run with `onnxruntime-react-native` |
| Decision layer | `src/services/ai/datevision/` — a line-by-line port of the Python `ai_analyse.py` + `resolver.py` | In-repo TypeScript |

iOS uses the same PaddleOCR engine (`paddleOnIos: true`), because Apple's Vision
framework does not read Persian. Both platforms therefore return the same text,
and the same decisions, from the same models.

The **web preview** has neither engine (both are native modules), so it uses the
deterministic mock analyzer instead of crashing on a native import. Analysis in
the browser is a UI demo, not the product.

The port keeps the Python behaviour: chat date separators anchor the messages
below them, UI furniture (`@handle`, `last seen`, bare timestamps) is ignored,
the whole message is resolved rather than just the neural spans, and a malformed
clock after `ساعت`/`at` triggers one cropped re-read instead of a guess. The
ambiguity rules are preserved too — an unclear AM/PM comes back as
`time_candidates`, and several distinct messages stay ambiguous.

The decision layer is tested against the original Python implementation:
606 resolver cases generated from `datevision_v2.resolver`, plus the V4
regression screenshot. Run them with `pnpm test:datevision`.

### Build workarounds for the native ML stack

Two native issues are handled outside the app code, because `android/` is
generated by `expo prebuild`:

1. **`onnxruntime-react-native` on Gradle 9.** Version 1.24.3 still calls
   `VersionNumber.parse(...)`, a class Gradle 9 removed.
   `scripts/patch-onnxruntime-gradle.cjs` runs from `postinstall` and deletes
   that dead branch — it only ever applied to React Native < 0.71. Upstream fix:
   [microsoft/onnxruntime#27385](https://github.com/microsoft/onnxruntime/pull/27385);
   drop the patch once a release containing it ships.
2. **Duplicate `libonnxruntime.so`.** `onnxruntime-react-native` extracts the
   library from the ONNX Runtime AAR, and `react-native-glyph-ocr` depends on the
   same AAR, so `mergeReleaseNativeLibs` finds it twice. The config plugin
   `plugins/with-onnxruntime-pickfirst.js` adds a `pickFirst` rule to
   `app/build.gradle`.

Both are no-ops once the underlying packages stop needing them.

Adding the OCR module changes native code, so the development client must be
rebuilt once (`pnpm prebuild && pnpm android`). At build time the config plugin
downloads the `arabic` pack (~12.7 MB) and packs it into the app; the device
itself never downloads anything. Expect a longer native build: ONNX Runtime and
PaddleOCR are now compiled in.

Optional metadata backup (derived text and analysis only — never images):

```
EXPO_PUBLIC_SUPABASE_URL=...
EXPO_PUBLIC_SUPABASE_ANON_KEY=...
```

Sync is one-directional and strictly optional — the local database is the source
of truth.

---

## Privacy

Every screenshot is read on device, and its text goes through
`services/privacy/privacyScanner.ts` before it is analysed. The scanner looks
for passwords, one-time codes, recovery phrases, card and bank details, identity
documents and medical records. Anything it flags is stored locally, marked
*Kept private*, and never analysed — its thumbnail is not even rendered.

The recognised text comes from the same OCR pass the analyzer uses, so the
screenshot is never decoded twice and nothing has to be uploaded to inspect it.

**Known limitation, stated plainly:** the scanner is a keyword and pattern
heuristic. It can now see the pixels' text, but it cannot tell a password from
the sentence "I forgot my password", so it will produce both false positives and
misses. Treat sensitive-content protection as partial, not a guarantee.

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
| `pnpm test:datevision` | Port-parity tests for the offline analyzer |
| `pnpm lint` | Expo lint |
| `eas build --profile apk-arm64 --platform android` | Cloud release APK, arm64 only |

`android/` and `ios/` are generated and git-ignored — configuration lives in
`app.json` and the module folder.
