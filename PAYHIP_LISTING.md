# Payhip Listing Kit — US Import Duty & Landed Cost Estimator (Offline Pro — $19 One-Time)

> **Upfront cost:** $0 (Payhip Free plan takes 5% only on completed sales).
> **File to upload:** Run `npm run build` locally to generate `release/us-import-duty-estimator-pro.html` (gitignored so it stays private for paying buyers), upload it to Payhip, then rebuild the free Worker with `PRO_CHECKOUT_URL="https://payhip.com/b/YOUR_ID" npm run build && npx wrangler deploy`.

---

## Competitor check (Dec 1, 2026) — why this listing leads with batch + one-time price
| Option | What it does | Price |
|---|---|---|
| tariffsapi.com free calculator | One HTS code at a time: base duty, Section 301/232/338, MPF, HMF; full landed-cost breakdown needs a free email sign-in | Free |
| tariffsapi.com Starter | Adds bulk CSV import, 1,000 API calls/month | $99/month ($74/month yearly) |
| Brokerage/forwarder calculators (Flexport, Warp, AMZPrep) | Single-product or account-based tools | Free or tied to their services |
| **This tool** | Whole SKU list from one CSV, landed cost per unit, margin and DDP retail price, works offline | **$19 once** |

Our gaps, stated in the listing so buyers aren't surprised: 25 built-in HTS categories (other codes need you to enter the base rate), China Section 301 only (newer or other-country tariffs go in as one extra % for the batch), no AD/CVD.

## Product Title
```text
Batch US Import Duty & Landed Cost Calculator — Whole SKU List, Offline, $19 Once
```

## Price
- **$19 one-time.** No subscription, instant download.

## Short Hook
```text
Free duty calculators price one HTS code at a time, and bulk CSV import usually means a monthly plan. Paste your whole SKU list here instead: get duty, MPF, HMF, landed cost per unit, margin and a DDP retail price for every SKU, in one file that runs offline.
```

## Full Description (Copy-Paste into Payhip)
```markdown
**Price your whole catalog's import costs in one go, for $19 once.**

Free duty calculators handle one HTS code at a time. Tools that take a full CSV usually charge monthly. This is a single HTML file you open in your browser: drop in your supplier or Shopify SKU sheet and get every SKU's landed cost in seconds. Nothing is uploaded anywhere.

**Try it free first:** the free web version prices up to 5 SKUs. Pro removes the limit and adds the exports below.

### What you get
- **Unlimited batch CSV:** 10 or 5,000 SKUs, priced as one consolidated entry (MPF split across SKUs to the cent) or one entry per SKU
- **Per SKU:** base duty, China Section 301, Section 232, MPF, ocean HMF, landed cost per unit, current margin and a suggested DDP retail price
- **`us-landed-cost-breakdown.csv`:** the full duty stack for every SKU, ready for your spreadsheet
- **`ddp-pricing-runbook.md`:** total cash outlay, China-origin exposure and the SKUs losing the most margin
- **What-if tariffs:** add an extra tariff % across the batch to see the impact before it happens

### Current rules built in
- **CBP MPF for FY2027** (from Oct 1, 2026): 0.3464% of value, minimum $34.58, maximum $670.86 per formal entry; $2.77 for informal entries. FY2026 rates apply automatically to earlier entry dates.
- **Ocean HMF** 0.125%, applied only to ocean shipments.
- **USMCA:** $0 MPF and 0% base duty for qualifying Canada and Mexico goods.
- **China Section 301** with the Hong Kong origin exemption; **Section 232** steel and aluminum.
- **25 common e-commerce HTS categories** built in (apparel, footwear, electronics, drinkware, furniture, beauty, jewelry, toys, hardware, auto parts and more).

### Built to avoid silent mistakes
If an HTS code isn't built in, the tool stops and asks for its base rate instead of assuming 0%. Malformed numbers (a lone "%", "$" or text) are flagged as errors, not treated as zero, and the export stays locked until every row is valid.

### Good to know
- Estimates for planning and pricing, not a customs filing. Confirm classifications and rates with your customs broker.
- China Section 301 is built in. For other or newer tariffs, enter them as an extra % for the batch.
- Anti-dumping and countervailing duties are not included.
- Works on Mac, Windows and Chromebook in any modern browser, fully offline.
```

## FAQ (add to the Payhip page or answer in messages)
**My HTS code isn't in the 25 categories. Can I still use it?**
Yes. Add a "Base Rate" column with the rate from the HTS schedule (for example 4.5%). The tool uses it and shows the row as manually confirmed.

**Does it cover the newest tariffs?**
China Section 301, Section 232 and FY2027 MPF are built in. For other tariffs, use the extra tariff % to model them across the batch. Rates change often; check current rates with CBP or your broker.

**Is my data uploaded?**
No. The file runs in your browser with no network calls.

**Can I try it first?**
Yes. The free web version prices your first 5 SKUs with the same engine.

> Refund wording and any free-updates promise are Hyon's call; add them here once decided.
