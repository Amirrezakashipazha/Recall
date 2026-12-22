# Recall: business logic, packages and pricing (Iran)

Updated 22 December 2026 (1 Dey 1405), from a reading of the code. Market figures were collected on 12 December 2026. The prices are proposals that have not been tested with users.

## 1. What Recall does

The user takes a screenshot as usual. Recall finds it, reads the date and time in it, files it and reminds them before the event.

```
screenshot → detected → "Analyse?" → privacy check → read online (Gemini) or on the phone → saved on the phone → reminder
```

**What it is worth to a user:** "I screenshot an appointment, a chat or a ticket, and I don't forget it."

### Two readers

| | Online (paid plans only) | On the phone (everyone, free included) |
|---|---|---|
| Analyser | Gemini `gemini-3.5-flash-lite` through Metis | DateVision (own model and date rules) with Tesseract OCR |
| Reads | Titles, summaries, dates, times, places, people, prices, brands, links | Dates and times only, Persian and English, Jalali calendar |
| Categories | All twelve | "Events" or "Everything else" |
| Cost per screenshot | Real money, from your Metis balance | None |
| Internet | Required | Not needed |
| Server, account, API key | Metis key, built into the app | None |
| Platform | Android, iOS | Android |

The online reader is what makes the app genuinely useful. The on-phone reader is what makes it work in Iran on a bad connection, for free, all month — offline, private and Jalali-aware, with no running cost.

**This is what changed about the business.** Recall used to cost nothing per user. It now has a real marginal cost, so free usage has to be capped — which is also, for the first time, a reason to pay that users can feel every day.

## 2. What you can and cannot sell today

### Works now
- Automatic screenshot detection, with an "Analyse?" question or automatic analysis
- "Analyse a photo" for a picture picked by hand
- Online reading: titles, summaries, categories, dates, times, places, people, prices, brands and links
- On-phone reading of dates and times, with no internet and no cost
- Automatic reminder before the event
- Library, inbox, search, delete with undo
- Persian and English interface, right-to-left

### Promise these carefully

Everything in the first column works **online, with allowance left**. Say so,
because every user meets the fallback eventually.

| Feature | Online | Fallen back to the phone |
|---|---|---|
| Summaries, prices, places, people, products | Read | Not read — dates and times only |
| Collections such as Shopping, Travel or Food | All twelve categories | "Events" or "Everything else" |
| Search | Searches everything the online reading extracted | Finds dates, times and the lines they came from |
| iOS | Works | No analyser; analysis fails there |

### Do not promise these at all

| Feature | What the code does |
|---|---|
| "Add to calendar" | Schedules a notification; nothing is added to the phone calendar |
| "Back up to Supabase" (switch in Settings) | Left-over code: no sign-in, no restore |

## 3. Fix before charging anyone

1. **Set up Cafe Bazaar.** Payment is written (subscriptions checked on the phone, no server). In the developer panel create the subscriptions `recall_monthly` and `recall_6months`, and put the app's RSA key in `.env` as `EXPO_PUBLIC_BAZAAR_RSA_KEY`. Without the key nothing can be bought and reminders are not limited — the online-analysis allowance applies regardless, because it costs you money either way. Myket is not covered. A modified app can fake a purchase, since no server checks it.
2. **Put a hard spending cap on the Metis account.** This is not optional. The Metis key is built into the APK and readable by anyone who unzips it, and the 50-a-month quota lives in the app, where a modified build can ignore it. The cap is the only thing that turns a leaked key into a bounded loss instead of an unbounded bill. Set it, and check the Metis usage report against your subscriber count — only paid plans call Metis, so traffic you cannot account for is a leak. Rotate the key when that happens.
3. **Re-check what the app promises.** The online reader does deliver the Shopping, Places, Reply later and Travel examples onboarding shows, and does fill the search box's "Prices, places, people, anything" — but only while the user is online with allowance left. Make sure the copy is also true of the on-phone reading, because that is the fallback every user eventually hits.
4. **Finish or remove the "Back up to Supabase" switch.** It still does nothing, and nothing else in the app needs Supabase now — analysis talks straight to Metis. Removing it would let you drop the dependency entirely.
5. **Decide about over-the-air updates.** `app.json` still points to Expo's update server. It sends no screenshots, but it is an online service. Remove it if you want none.
6. **Measure accuracy on both readers** with real Persian screenshots. A missed or wrong reminder is what loses a paying user — and if the on-phone fallback is bad enough, a free user never stays long enough to see why the paid plan is worth buying.
7. **The privacy check now has teeth it cannot back up.** It reads file names only, and it is the sole thing standing between a sensitive screenshot and an upload to Gemini. Make it read pixels (the `LocalTextExtractor` seam in `privacyScanner.ts`) before a public build uploads anything. A weak check was untidy when nothing left the phone; it is a real exposure now that something does.

## 4. Recommended packages

1 Toman = 10 Iranian Rial (IRR). There is one paid feature set, sold for two periods. Online analyses are metered — each one costs you money — so the plans differ in how many a user gets, not in which features they unlock.

| Package | Period | Price (IRR) | Price (Toman) |
|---|---|---|---|
| **Free** (رایگان) | — | 0 | 0 |
| **Monthly** (ماهانه) | 1 month | **690,000** | 69,000 |
| **6 months** (۶ ماهه) | 6 months | **3,490,000** | 349,000 |

The 6-month plan saves about 16% (about 58,200 Toman a month). Both paid plans have exactly the same features.

### Features per package

| Feature | Free | Monthly and 6 months |
|---|:---:|:---:|
| Automatic detection | ✅ | ✅ |
| **Accurate online analysis** | **—** | **50 per month** |
| On-phone date reading | Unlimited | Unlimited |
| Automatic reminders | 5 per month | Unlimited |
| Library, inbox and search | ✅ | ✅ |
| Persian and Jalali support | ✅ | ✅ |
| Privacy protection and pause | ✅ | ✅ |
| Custom reminder time, several reminders per event 🔨 | — | ✅ |
| Add to phone calendar 🔨 | — | ✅ |
| Backup to a file and restore 🔨 | — | ✅ |

🔨 = not built yet. All of these can be built without a server.

### Why the line is drawn there
- **Free costs you nothing, so it can stay open forever.** Detection, on-phone date reading, the library and reminders are all free and unlimited. No free user ever puts a request on your Metis bill.
- **The paid plans sell accuracy, and nothing else needs to.** Online reading is the one thing free does not get, and it is the one thing a user notices every single day. That is a far better thing to sell than unlimited reminders.
- **Being on free costs accuracy, never access.** Every screenshot is still read, still filed, still reminded about — just less well, and the screenshot itself says so and points at Plans. Nobody is locked out of their own library.
- **The risk is now the reverse of the old one.** Free users cost nothing, so the thing to watch is whether on-phone reading is *good enough to keep them* until they see why the paid plan is worth it. If it is too weak, they leave before converting.
- **Never charge for privacy or safety.**

## 5. Unit economics

### Assumptions
| Item | Value |
|---|---|
| Store commission | 15% up to 1 billion Toman a year, then higher ([secondary sources](https://peivast.com/p/264671); confirm with each store) |
| VAT | 10%, assumed included in the price |
| Cost per online analysis | **$0.0011** (measured on a real Persian chat screenshot through Metis, 1 Dey 1405) |
| Cost per free user | **None** — free users never upload anything |
| Cost per on-phone analysis | None |

At 50 analyses a month a subscriber costs you **$0.055** at the absolute worst, and only if they use every one. Against the 53,300 Toman that subscription nets you, that is a rounding error — the allowance could be ten times larger and still not threaten the margin. If users complain about hitting 50, raise it in `services/billing/plans.ts`; the economics will not notice.

Because the free plan has no online analyses at all, your Metis bill scales with **paying** users only. That is the whole reason the line is drawn there.

### What you keep per sale (Toman)

| Plan | Price | Net after VAT and store |
|---|---|---|
| Monthly | 69,000 | 53,300 |
| 6 months | 349,000 | 269,700 |

Your costs stay close to fixed: store fees and your time, plus Metis usage that scales only with **paying** users. A monthly subscriber nets 53,300 Toman and costs at most $0.055 of Gemini, so every plan you sell is profitable from the first one, and free users at any scale cost nothing.

### Reality check: 10,000 active users

Assume 3% pay (300 people), all on the 6-month plan.

| | Toman per month |
|---|---|
| Income after VAT and store | about 13.5 million |

That is well below one monthly minimum wage (about [16.6 million Toman](https://nabzgheymat.ir/%D8%AD%D9%82%D9%88%D9%82-%DA%A9%D8%A7%D8%B1%DA%AF%D8%B1%D8%A7%D9%86-%DB%B1%DB%B4%DB%B0%DB%B5-%D8%AF%D8%B1-%D8%A2%D8%A8%D8%A7%D9%86-%E2%94%82-%D8%A8%D8%B1%D8%A2%D9%88%D8%B1%D8%AF-%DB%B7%DB%B8-%D9%85/)). Reaching it takes about 370 paying users, or about 12,300 active users at 3%. At 100,000 active users the income is about 135 million a month. Also consider selling the Persian date reader to businesses (clinics, booking and calendar apps).

## 6. Price comparison

| Service | Monthly price (Toman) |
|---|---|
| Filimo | about [218,000](https://nabzgheymat.ir/%D9%82%DB%8C%D9%85%D8%AA-%D8%A7%D8%B4%D8%AA%D8%B1%D8%A7%DA%A9-%D9%81%DB%8C%D9%84%DB%8C%D9%85%D9%88%D8%8C-%D9%86%D9%85%D8%A7%D9%88%D8%A7-%D9%88-%D9%81%DB%8C%D9%84%D9%85%D9%86%D8%AA-%D8%AF/) |
| Taaghche Unlimited | about [158,000](https://taaghche.com/subscription/giftcard) (gift-card page) |
| **Recall monthly** | **69,000** |
| **Recall 6 months**, per month | **58,200** |

Recall is priced as a small utility. If few people buy, test a lower 6-month price before adding more plans.

## 7. Keeping prices healthy

Annual inflation is about [80% (Aban 1405)](https://www.eghtesadnews.com/%D8%A8%D8%AE%D8%B4-%D8%A7%D9%82%D8%AA%D8%B5%D8%A7%D8%AF%DB%8C-67/820193-%D9%86%D8%B1%D8%AE-%D8%A8%DB%8C%DA%A9%D8%A7%D8%B1%DB%8C-%D8%AF%D8%B1-%D8%AA%D8%A7%D8%A8%D8%B3%D8%AA%D8%A7%D9%86-%D8%A7%D9%81%D8%B2%D8%A7%DB%8C%D8%B4-%DB%8C%D8%A7%D9%81%D8%AA-%D8%AA%D9%88%D8%B1%D9%85-%D8%A2%D8%A8%D8%A7%D9%86-%D8%A8%D9%87-%D8%AF%D8%B1%D8%B5%D8%AF-%D8%B1%D8%B3%DB%8C%D8%AF).

- Review prices every 3 months. Change them in the store panel where possible.

## 8. Order of work

1. Make the privacy check read pixels, not file names, before any public build uploads anything. Only paying users upload, but they are the ones you can least afford to burn.
3. Correct onboarding and search text; finish or remove the Supabase sync switch.
4. Test accuracy on both readers, then launch **Free only** on Cafe Bazaar and Myket.
5. Measure how many people spend all three online analyses, and how early in the month. That number is the whole case for the paid plan — if free users never reach three, lower it; if they hit it in two days, 50 may be too small as well.
6. Add in-app purchase and the paid features, then launch the **paid plans**.
