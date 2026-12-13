# Recall: business logic, packages and pricing (Iran)

Prepared 12 December 2026 (21 Azar 1405), from a reading of the code and public market sources. The prices are proposals that have not been tested with users.

## 1. What Recall does

The user takes a screenshot as usual. Recall finds it, reads it, files it and reminds them if it contains something time-bound.

```
screenshot → detected → privacy check → analysed → saved locally → reminder
```

**What it is worth to a user:** "I screenshot an appointment, a chat or a ticket, and I don't forget it."

### Two analysers, two different products

| | On-device (DateVision + Tesseract) | Cloud AI (Gemini) |
|---|---|---|
| Reads | Dates and times only, Persian and English, Jalali calendar | Whole screenshot: title, summary, category, intent, prices, places |
| Categories | "Events" or "Everything else" | 12 categories |
| Cost per screenshot | None | Real money, in dollars |
| Internet | Not needed | Needed |
| Platform | Android | Android, iOS, web |

Your strongest asset for Iran is the first column: offline, private, Jalali-aware, with no running cost.

## 2. What you can and cannot sell today

### Works now
- Automatic screenshot detection
- Date and time reading on the phone (Android)
- Automatic reminder before the event
- Library, search, inbox
- Persian and English interface, right-to-left
- Cloud AI analysis, once a server and key are configured

### Looks like a feature, but do not sell it yet

| Feature | What the code does |
|---|---|
| Price watch, wishlist, read later, note | Only marks the item as handled |
| "Add to calendar" | Schedules a notification; nothing is added to the phone calendar |
| Cloud backup | Upload only, no restore, and no sign-in, so the database rules would reject the upload |
| iOS | No on-device analyser; an unconfigured build falls back to the **mock**, which invents results |

## 3. Fix before charging anyone

1. **No accounts, payment or quota.** There is nothing to lock a paid feature behind. Add store billing (Cafe Bazaar, Myket), a user identity and a server-side usage counter.
2. **The analysis endpoint has no per-user limit.** The app's Supabase key is public, so anyone who extracts it can spend your AI budget.
3. **Sensitive screenshots can be uploaded.** The privacy scanner only sees file and album names because OCR is not connected to it, and its rules are English only. A bank card or one-time password (رمز پویا) screenshot would go to the cloud. Connect Tesseract to the scanner and add Persian rules.
4. **The app promises "No uploads".** That is untrue with cloud AI. Change the onboarding text and ask for consent.
5. **Gemini access from Iran.** Iran is reported as not being a supported region ([Google forum and region list](https://ai.google.dev/gemini-api/docs/available-regions)). A server abroad may work technically but can still breach Google's terms and get the key suspended. Read the terms before building a paid tier on it, or plan for a self-hosted model.
6. **Measure on-device accuracy** on real Persian screenshots. A missed or wrong reminder is what loses a paying user.
7. **Never ship a build that can reach the mock analyser.**

## 4. Recommended packages

1 Toman = 10 Iranian Rial (IRR).

| Package | Period | Price (IRR) | Price (Toman) |
|---|---|---|---|
| **Free** (رایگان) | — | 0 | 0 |
| **Plus** (پلاس) | Monthly | **690,000** | 69,000 |
| | Yearly | **4,900,000** | 490,000 |
| **Pro** (حرفه‌ای) | Monthly | **1,890,000** | 189,000 |
| | Yearly | **16,900,000** | 1,690,000 |
| Extra pack: 100 AI analyses | One-off | **990,000** | 99,000 |

Yearly saves about 41% on Plus and 25% on Pro.

### Features per package

| Feature | Free | Plus | Pro |
|---|:---:|:---:|:---:|
| Automatic detection | ✅ | ✅ | ✅ |
| On-device date reading | Unlimited | Unlimited | Unlimited |
| Automatic reminders | 5 per month | Unlimited | Unlimited |
| Library and basic search | ✅ | ✅ | ✅ |
| Persian and Jalali support | ✅ | ✅ | ✅ |
| Privacy protection and pause | ✅ | ✅ | ✅ |
| Custom reminder time, several reminders per event 🔨 | — | ✅ | ✅ |
| Add to phone calendar 🔨 | — | ✅ | ✅ |
| Cloud AI: categories, summaries, prices, places | 5 in total, as a trial | — | 200 per month |
| Smart collections and search inside AI results | Trial items | — | ✅ |
| Backup and restore 🔨 | — | — | ✅ |
| Price watch 🔨 | — | — | Later |

🔨 = not built yet.

### Why the line is drawn there
- **Free must show the magic.** Detection and date reading cost you nothing, so leave them open.
- **Plus sells convenience** with no running cost, so almost all of it is margin. Today its only real benefit is unlimited reminders; build the two 🔨 items before launching it.
- **Pro sells the AI**, because every use costs money. It always has a cap, never "unlimited".
- **Never charge for privacy or safety.**

## 5. Unit economics

### Assumptions
| Item | Value |
|---|---|
| Free-market dollar | about 290,000 Toman ([21 Azar reports](https://tabnak.ir/fa/news/4207653/%D8%AF%D9%84%D8%A7%D8%B1-%D8%AF%D8%B1-%DA%A9%D8%A7%D9%86%D8%A7%D9%84-%DB%B2%DB%B9%DB%B3-%D9%87%D8%B2%D8%A7%D8%B1-%D8%AA%D9%88%D9%85%D8%A7%D9%86-%D8%A2%D8%B1%D8%A7%D9%85-%DA%AF%D8%B1%D9%81%D8%AA)) |
| Store commission | 15% up to 1 billion Toman a year, then higher ([secondary sources](https://peivast.com/p/264671); confirm with each store) |
| VAT | 10%, assumed included in the price |
| Tokens per screenshot | about 2,000 in and 500 out (estimate, not measured) |

### AI cost per screenshot ([third-party price list](https://costgoat.com/pricing/gemini-api); check Google's page)

| Model | USD per 1M tokens, in / out | Toman per screenshot |
|---|---|---|
| 3.1 Flash-Lite | 0.25 / 1.50 | about 360 |
| 3.5 Flash-Lite | 0.30 / 2.50 | about 540 |
| 3.8 Flash, from January 2027 | 1.50 / 7.50 | about 1,960 |

The code defaults to full Flash models (`gemini-3.7-flash` on the server, `gemini-3.6-flash` on the device). **Change to Flash-Lite.** On a full Flash model, a Pro user at the cap can cost more than they pay. The 3.1 model is reported to shut down in May 2027.

### Margin per paying user (Toman, Flash-Lite at 400)

| Plan | Net after VAT and store | AI cost at full cap | Margin at full cap |
|---|---|---|---|
| Plus monthly | 53,300 | 0 | 53,300 |
| Plus yearly | 378,600 | 0 | 378,600 |
| Pro monthly | 146,000 | 80,000 | 66,000 |
| Pro yearly | 1,306,000 | 960,000 | 346,000 |

Server and hosting costs are not included.

The free trial costs about 2,000 Toman per user who uses it, or 20 million Toman per 10,000 users. That is why the trial is 5 analyses once, not a monthly allowance.

### Reality check: 10,000 active users

Assume 3% pay (210 Plus and 90 Pro, all yearly) and Pro users use 40% of their cap.

| Source | Toman per month |
|---|---|
| Plus | about 6.6 million |
| Pro, after AI cost | about 6.9 million |
| **Total** | **about 13.5 million** |

That is less than one monthly minimum wage (about [16.6 million Toman](https://nabzgheymat.ir/%D8%AD%D9%82%D9%88%D9%82-%DA%A9%D8%A7%D8%B1%DA%AF%D8%B1%D8%A7%D9%86-%DB%B1%DB%B4%DB%B0%DB%B5-%D8%AF%D8%B1-%D8%A2%D8%A8%D8%A7%D9%86-%E2%94%82-%D8%A8%D8%B1%D8%A2%D9%88%D8%B1%D8%AF-%DB%B7%DB%B8-%D9%85/)). Consumer subscriptions pay off only at around 100,000 active users or better conversion. Also consider selling the on-device Persian date reader to businesses (clinics, booking and calendar apps).

## 6. Price comparison

| Service | Monthly price (Toman) |
|---|---|
| Filimo | about [218,000](https://nabzgheymat.ir/%D9%82%DB%8C%D9%85%D8%AA-%D8%A7%D8%B4%D8%AA%D8%B1%D8%A7%DA%A9-%D9%81%DB%8C%D9%84%DB%8C%D9%85%D9%88%D8%8C-%D9%86%D9%85%D8%A7%D9%88%D8%A7-%D9%88-%D9%81%DB%8C%D9%84%D9%85%D9%86%D8%AA-%D8%AF/) |
| Taaghche Unlimited | about [158,000](https://taaghche.com/subscription/giftcard) (gift-card page) |
| **Recall Plus** | **69,000** |
| **Recall Pro** | **189,000** |

Plus is priced as a small utility. Pro sits near an entertainment subscription, which is a hard sell for a utility. Test it: if few people buy, try 149,000 Toman with a cap of 120.

## 7. Keeping prices healthy

Annual inflation is about [80% (Aban 1405)](https://www.eghtesadnews.com/%D8%A8%D8%AE%D8%B4-%D8%A7%D9%82%D8%AA%D8%B5%D8%A7%D8%AF%DB%8C-67/820193-%D9%86%D8%B1%D8%AE-%D8%A8%DB%8C%DA%A9%D8%A7%D8%B1%DB%8C-%D8%AF%D8%B1-%D8%AA%D8%A7%D8%A8%D8%B3%D8%AA%D8%A7%D9%86-%D8%A7%D9%81%D8%B2%D8%A7%DB%8C%D8%B4-%DB%8C%D8%A7%D9%81%D8%AA-%D8%AA%D9%88%D8%B1%D9%85-%D8%A2%D8%A8%D8%A7%D9%86-%D8%A8%D9%87-%D8%AF%D8%B1%D8%B5%D8%AF-%D8%B1%D8%B3%DB%8C%D8%AF).

- Review prices every 3 months.
- Keep prices and caps on the server so you can change them without an app release.
- Recalculate Pro when the dollar moves more than 15%.
- Do not sell lifetime Pro.

## 8. Order of work

1. Privacy fix, honest consent text, no mock in release builds.
2. Test on-device accuracy, then launch **Free only** on Cafe Bazaar and Myket (Android).
3. Measure how many people return and how many reach 5 reminders in a month.
4. Add billing and the two Plus features, then launch **Plus**.
5. Resolve the AI provider question, add accounts and quota, then launch **Pro**.
