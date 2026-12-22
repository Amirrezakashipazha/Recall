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
Asks "Analyse this screenshot?" (can be turned off in Settings)
        ↓
Privacy pre-check              (on device, before anything is uploaded)
        ↓
AI analyses it                 (online: Gemini via Metis — accurate;
                                offline or out of allowance: on the phone,
                                Tesseract OCR and date reading)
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

Recall runs with nothing configured: every screenshot is then read on the
device, which needs an Android build that includes the native OCR module.

Setting up online analysis (see [Analysis](#analysis) below) adds the accurate
reading on top of it. Screenshots that pass the privacy check are then uploaded
to Gemini while the phone is online; everything else still happens on the phone.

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
    (tabs)/                     Home · Calendar · Library · Inbox · Search · Settings
    screenshot/[id].tsx         Detail
    collection/[category].tsx   Smart collection
    onboarding/                 5-step first run
  components/                   UI, all styled with NativeWind
  services/
    ai/                         Both readers, and the choice between them
    calendar/                   The month grid, and the dates read out of the library
    database/                   SQLite schema and repositories
    screenshots/                Permissions, monitor, queue, pipeline
    privacy/                    On-device sensitive-content scanner
    notifications/              What is worth interrupting for
    sync/                       Optional Supabase mirror
  store/                        Zustand: settings + library read model
  types/                        Domain types

supabase/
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

Nothing is ever lost to a bad network: the screenshot is recorded locally
first, and analysis is a separate, retryable step. Losing the network does not
even delay it — the on-phone reader takes over, and *Run again* on the detail
screen re-reads the screenshot online once the connection is back.

### Duplicate protection

Two layers. The platform asset id stops the same screenshot being re-detected;
a SHA-256 of the compressed image stops the same picture being analysed twice
under a new id.

---

## Analysis

Two readers, one interface (`services/ai/types.ts`). `analyzeScreenshot()` in
`services/ai/index.ts` is the only way either of them is reached, and it picks
between them per screenshot:

| | Online reader | On-phone reader |
|---|---|---|
| Model | `gemini-3.5-flash-lite` via [Metis](https://metisai.ir) | DateVision + Tesseract OCR |
| Reads | Title, summary, category, intent, dates, times, places, people, prices, brands, products, links | Dates and times only |
| Needs internet | Yes | No |
| Plans | Paid only | Everyone, free included |
| Cost per screenshot | $0.0011, metered per plan | None |
| Leaves the device | Yes, after the privacy check | No |

The online reader wins whenever all four of these hold — a Metis endpoint is
configured, *Online analysis* is on in Settings, the plan includes analyses that
are not yet spent, and the phone is online. Otherwise the screenshot is read on
the phone and the result is tagged with a `degradedReason`, which is what puts
the **"Read on this phone — may not be accurate"** notice on the detail screen.

### Monthly allowance

| Plan | Online analyses | On-phone reading |
|---|---|---|
| Free | **None** | Unlimited |
| Monthly / 6 months | 50 a month | Unlimited |

**Online reading is the paid feature.** A free user never uploads anything and
never costs anything to serve — every screenshot is read on the phone, and the
notice on the detail screen says so and points at Plans. Having none costs
accuracy, never access.

The count is per Persian calendar month, matching reminders, and is spent only
once a request has actually come back — a call that never reached Metis was
never charged, so it must not cost the user an analysis.

`chooseRoute()` checks the allowance *before* the network, so a free user is
told that online reading needs a plan rather than that they are offline.

One development-only exception, in `planForCloud()`: with no Bazaar key there is
no way to hold a plan at all, so a `__DEV__` build is treated as `monthly` to
make the feature testable. A release build gets no such help — without billing
every user is free, so nothing is uploaded and nothing is charged.

### Setting up online analysis

One environment variable:

```
EXPO_PUBLIC_METIS_API_KEY=tpsg-...
```

Requests go straight from the phone to `api.metisai.ir`. Recall runs no server
of its own, so there is nothing of Recall's to deploy, pay for, or have blocked
between an Iranian user and Metis. Without the key the app reads every
screenshot on the phone and uploads nothing.

> **The key is in the APK, and that is a deliberate trade.** `EXPO_PUBLIC_*`
> values are inlined into the JS bundle at build time, so anyone who unzips a
> release can read the key and spend your Metis balance. Building it in is what
> puts it there, not what hides it, and no amount of obfuscation changes that —
> the app has to send the key, so the app has to contain it.
>
> What actually limits the damage:
>
> - **A hard spending cap on the Metis account.** This is the real protection.
>   It turns a leaked key into a bounded loss plus a rotation, instead of an
>   unbounded bill.
> - **Watch the usage report.** Volume should track your subscriber count; only
>   paid plans ever call Metis, so traffic from nowhere is a leak.
> - **Rotate the key** on each release if usage ever looks wrong.
>
> The alternative is a proxy holding the key server-side, which is what
> `EXPO_PUBLIC_METIS_BASE_URL` would point at. It was considered and dropped:
> it means running a server, and a foreign-hosted one may be unreachable from
> Iran — which would break online reading for exactly the users it is for.

---

## Optional metadata backup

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

That check is what the online reader's safety rests on: it runs in
`processingPipeline.ts` before the image is compressed, let alone uploaded, and
clearing it is the only way a screenshot reaches Gemini. Turning *Online
analysis* off in Settings stops uploads entirely and puts Recall back to reading
everything on the phone.

**Known limitation, stated plainly:** the shipped scanner is a heuristic that can
only read file and album names, because there is no on-device text recognition
in this build. It therefore reports `unknown` rather than `safe` for screenshots
it cannot actually inspect, and it will miss a password that only exists in
pixels. The `LocalTextExtractor` interface in the same file is the seam for a
real fix — an ML Kit (Android) / Vision framework (iOS) native module. Until
that lands, treat sensitive-content protection as partial, not a guarantee.

---

## Notifications

Recall asks about each new screenshot, with **Analyse** and **No** buttons that
work while the app is closed. Unanswered ones wait on Home and in Inbox. Turn this
off by choosing *Always analyse* in Settings.

Otherwise Recall interrupts rarely: at most a handful a day, never twice within 20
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
