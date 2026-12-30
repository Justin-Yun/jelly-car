# What makes an Ioniq 5 deal good

**Use this every time you judge a listing, so results stay consistent.**
Claude: follow it, and never invent a rule that is not here. Anything marked
**DECIDE** is still open, so ask instead of guessing.

The page score is the first pass. This doc is the check you run on the top few.

## Step 1. Hard gates (fail any = skip, no score)

Same as `dev/src/lib/criteria.ts`:

- [ ] Hyundai Ioniq 5, **Limited** trim
- [ ] Model year **2024+**
- [ ] **Under 30,000 miles**
- [ ] Within **60 miles**
- [ ] Used or Hyundai Certified (not new)
- [ ] **Out-the-door price under $35,000** (listed price plus fees and tax; if
  fees are unknown, listed price must leave room for them). The code enforces
  the listed price under $35,000; fees are your check
- [ ] History shows `NO_SALVAGE_TITLE` and `NO_ACCIDENTS_REPORTED`
  (no history listed = keep, note "verify history")

## Step 2. The score (0-90, computed by the code)

| Part | Max | How |
|---|---|---|
| Price vs. market median | 45 | Median of the current batch. At median = 22.5. Each 1% under adds 2.25 |
| Miles | 25 | 25 at 0 mi, falls to 0 at 30,000 (the mileage cap) |
| Hyundai Certified | 15 | Yes = 15 |
| Model year 2025+ | 5 | Yes = 5 |

Distance and price drop are not scored. Distance is
still a hard gate (60 mi), and a price drop is still a Step 3 check.

**Year comes first:** 2025 or newer leads the page at
any score. A 2024 shows by default only when it is Great (50+).

Tiers: **Great 50+**, **Good 35-49**, **Rest under 35** (not stored).
Formulas live in `dev/src/lib/score.ts`. Change them there, then update this table.

## Step 3. Judgment checks (for Great deals, before contacting a dealer)

Answer each with yes, no or unknown. Unknown means verify, not assume.

1. **Price is real.** The listed price matches the dealer site? Is it
   "out-the-door", or does it hide fees, add-ons or a required finance deal?
2. **Price trend.** Dropped recently, flat, or rising? Drops are a good sign.
3. **Days listed.** Long on the lot = more room to negotiate. 30+ days counts as
   "long".
4. **Battery and charging.** Any battery warning, recall or charging issue noted?
5. **Certified terms.** If Hyundai Certified, is the warranty transfer in
   writing?
6. **Condition.** Photos match the description? Tires, scratches, interior wear?
7. **Dealer reputation.** Reviews acceptable? Minimum rating 4.0.
8. **Color and options.** Anything you refuse? DECIDE: must-haves and
   deal-breakers (colors, packages, seat type).

## Step 4. Verdict

| Verdict | When |
|---|---|
| **Act now** | Great tier, all hard gates pass, no "no" in Step 3, a few "unknown" at most |
| **Worth a message** | Good tier, or Great with unresolved unknowns |
| **Watch** | Fails one Step 3 check but price is strong. Star it |
| **Skip** | Any hard gate fails, or a Step 3 deal-breaker |

## Step 5. Record it

For a listing you judge, write one line into its notes: verdict, date, and the
one reason. Example: `Act now (2026-12-14): 8% under median, CPO, no fees seen`.
Never put names, phone numbers, your ZIP or other personal details in notes.

## Open decisions

- [x] Days-listed cutoff for "long": 30+
- [x] Minimum dealer review rating: 4.0
- [ ] Deal-breakers: colors, options, trim features
- [ ] Should "Act now" need Certified, or is non-certified fine if cheap enough?
