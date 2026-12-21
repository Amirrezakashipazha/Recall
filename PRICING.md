# Recall: business logic, packages and pricing (Iran)

Updated 20 December 2026 (29 Azar 1405), from a reading of the code. Market figures were collected on 12 December 2026. The prices are proposals that have not been tested with users.

## 1. What Recall does

The user takes a screenshot as usual. Recall finds it, reads the date and time in it, files it and reminds them before the event.

```
screenshot → detected → "Analyse?" (can be turned off) → privacy check → read on the phone → saved on the phone → reminder
```

**What it is worth to a user:** "I screenshot an appointment, a chat or a ticket, and I don't forget it."

### Everything runs on the phone

| | |
|---|---|
| Analyser | DateVision (own model and date rules) with Tesseract OCR |
| Reads | Dates and times only, Persian and English, Jalali calendar |
| Categories | "Events" or "Everything else" |
| Cost per screenshot | None |
| Internet | Not needed |
| Server, account, API key | None |
| Platform | Android |

This is your strongest asset for Iran: offline, private, Jalali-aware, with no running cost and no dependence on a foreign service.

## 2. What you can and cannot sell today

### Works now
- Automatic screenshot detection, with an "Analyse?" question or automatic analysis
- "Analyse a photo" for a picture picked by hand
- Date and time reading on the phone
- Automatic reminder before the event
- Library, inbox, search, delete with undo
- Persian and English interface, right-to-left

### Do not promise these

| Feature | What the code does |
|---|---|
| Summaries, prices, places, people, products | Not read. Only dates and times are extracted |
| Collections such as Shopping, Travel or Food | The analyser only produces "Events" or "Everything else" |
| Search | Finds dates, times and the lines they were read from, not the whole text of a screenshot |
| "Add to calendar" | Schedules a notification; nothing is added to the phone calendar |
| "Back up to Supabase" (switch in Settings) | Left-over code: no server, no sign-in, no restore |
| iOS | No analyser; analysis fails there |

## 3. Fix before charging anyone

1. **Set up Cafe Bazaar.** Payment is written (subscriptions checked on the phone, no server). In the developer panel create the subscriptions `recall_monthly` and `recall_6months`, and put the app's RSA key in `.env` as `EXPO_PUBLIC_BAZAAR_RSA_KEY`. Without the key nothing can be bought and nothing is limited. Myket is not covered. A modified app can fake a purchase, since no server checks it.
2. **The app promises more than it does.** Onboarding shows Shopping, Places, Reply later and Travel examples, and the search box says "Prices, places, people, anything". Change them to dates and reminders.
3. **Remove the "Back up to Supabase" switch.** It does nothing useful and contradicts "no online services".
4. **Decide about over-the-air updates.** `app.json` still points to Expo's update server. It sends no screenshots, but it is an online service. Remove it if you want none.
5. **Measure accuracy** on real Persian screenshots. A missed or wrong reminder is what loses a paying user.
6. **Do not oversell privacy protection.** The sensitive-content check sees only file names. Screenshots are not uploaded, but a sensitive one is still analysed and shown in Recall.

## 4. Recommended packages

1 Toman = 10 Iranian Rial (IRR). There is one paid feature set, sold for two periods: every user costs you nothing to serve, and there is no usage to meter.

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
| Date reading | Unlimited | Unlimited |
| Automatic reminders | 5 per month | Unlimited |
| Library, inbox and search | ✅ | ✅ |
| Persian and Jalali support | ✅ | ✅ |
| Privacy protection and pause | ✅ | ✅ |
| Custom reminder time, several reminders per event 🔨 | — | ✅ |
| Add to phone calendar 🔨 | — | ✅ |
| Backup to a file and restore 🔨 | — | ✅ |

🔨 = not built yet. All of these can be built without a server.

### Why the line is drawn there
- **Free must show the magic.** Detection and date reading cost you nothing, so leave them open.
- **The paid plans sell reliability and convenience.** Today its only possible benefit is unlimited reminders; build at least the calendar and custom-time items before launching it.
- **Never charge for privacy or safety.**

## 5. Unit economics

### Assumptions
| Item | Value |
|---|---|
| Store commission | 15% up to 1 billion Toman a year, then higher ([secondary sources](https://peivast.com/p/264671); confirm with each store) |
| VAT | 10%, assumed included in the price |
| Cost per screenshot and per user | None |

### What you keep per sale (Toman)

| Plan | Price | Net after VAT and store |
|---|---|---|
| Monthly | 69,000 | 53,300 |
| 6 months | 349,000 | 269,700 |

Your costs are fixed, not per user: your time and store fees.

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

1. Correct onboarding and search text, remove the Supabase switch.
2. Test accuracy, then launch **Free only** on Cafe Bazaar and Myket.
3. Measure how many people return and how many get 5 or more reminders in a month. Without a server, ask users or add an on-screen count they can report.
4. Add in-app purchase and the paid features, then launch the **paid plans**.
