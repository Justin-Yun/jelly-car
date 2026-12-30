# Refreshing the data (runbook for Claude)

Scripts can't fetch these sites: every one blocks plain requests. Claude
collects in a real browser instead, then the scripts do the rest. About 5
minutes.

**Stop rule:** if any page shows a CAPTCHA, "verify you are human", or a
block page, stop. Don't retry or work around it. Tell the user and skip
that source.

1. Get the search URLs (they include the ZIP from `.env`):
   `node --experimental-strip-types --no-warnings -e "import('./src/lib/config.ts').then(m=>console.log(m.loadConfig('..').urls))"`
2. **Autotrader:** open the `autotrader` URL in the browser. Print the
   snippet with `npm run -s bundle -- autotrader`, run it in that
   tab, and save the returned JSON as `dev/data/ioniq5/incoming/autotrader.json`.
   If it says `more`, open the next page (`&firstRecord=25`) and run it
   again, then merge the `records` arrays.
3. **AutoTempest:** open the `autotempest` URL. Run
   `npm run -s bundle -- autotempest` in that tab (it waits about
   15 s for all sources to load). Save the JSON as
   `dev/data/ioniq5/incoming/autotempest.json`. Large results: return only
   `records` to keep the output small.
   It reads both the classic page and the new results page (`layout` says
   which). If it says `blocked: ... layout may have changed`, don't save an
   empty file (the page would hide cars as gone): fix the selectors in
   `dev/src/browser/autotempest-run.ts` first.
4. Run `npm run update`. It prints new, updated and rejected counts, rebuilds both pages,
   checks the public one, then commits and pushes it (`main` only). Files move to
   `incoming/processed/`.
5. Open `dev/index.html` and check the top deal and the count of new listings.
   A car that no site showed in its latest run counts as "gone": the page
   hides it (`dev/src/lib/gone.ts`), but `listings.json` keeps it.
6. If step 4 says "Not synced" or "Not pushed", tell the user why. Nothing private left
   this computer.

What each source gives:

| Source | History (accidents, title) | VIN | Exact miles | Dealer address and phone |
|---|---|---|---|---|
| Autotrader | Yes | Yes | Yes | Yes |
| AutoTempest (Cars.com, CarGurus, dealer sites) | No: rows show "Unverified history" | Usually | Yes | No |

The same car on both sites is merged by VIN. Without a VIN, cars are
matched on year, miles within 100 and price within $1,500, and the row is
marked "Possible duplicate".

## Hyundai dealer sites (run now and then, about 10 minutes)

Seven dealers' own used-inventory pages, listed in `dev/dealers.json`
(Mountain, Planet, Schomp, Arapahoe, McDonald, and the two Phil Long stores in
Colorado Springs). Same stop rule as above.

1. For each dealer in `dealers.json` (skip one whose `note` says it is blocked,
   but try it again now and then): open its `usedUrl` in the browser. The URL
   already filters to Ioniq 5 where the site allows it.
2. Print the snippet with `npm run -s bundle -- dealersite <key>` (for example
   `mountain`), run it in that tab and keep the JSON. It scrolls the page in
   steps (lists load lazily), then reads VIN, price, miles and link.
3. If it says `blocked`, skip that dealer and tell the user. If it says `more`
   (the page has more vehicles than it embedded), open the next page and run it
   again, then merge the `records`.
4. Put every dealer's `records` into one file,
   `dev/data/ioniq5/incoming/dealersite.json`:
   `{"collectedAt": "<today>", "source": "dealersite", "blocked": null, "records": [...]}`.
5. Run `npm run update`. Cars already seen on Autotrader merge by VIN (the
   row then lists both sources). Dealer sites give no accident history, so
   dealer-only rows say "verify history".
   McDonald and Planet list pages show no miles: those come from Autotrader or
   AutoTempest when the VIN matches, else the row says "verify miles".
   Dealer-only runs skew the median price that scores use, so run this together
   with fresh Autotrader and AutoTempest files (same day is fine).

Distances come from the optional local file `dev/data/ioniq5/dealer-distances.json`; without
one the row says "verify distance". The two Phil Long stores (Colorado Springs) skip the
60-mile rule, and only for this source. Check the extractor logic with
`node --experimental-strip-types --no-warnings dev/scripts/check-dealersite.ts`.

## Prompts to paste

Paste one into a Claude session in this folder. If a run finds 0 cars, the site may have
changed its layout: ask Claude to check the selectors in `dev/src/browser/` against the live page.

### Dealer refresh prompt (about 5 minutes)

```text
Refresh the Ioniq 5 dealer listings for jelly-car. Follow dev/docs/collecting.md:
collect Autotrader and AutoTempest in your built-in browser, save the results to
dev/data/ioniq5/incoming/, then run `npm run update` (it rebuilds both
pages and publishes the public one). Stop and tell me if any site shows a CAPTCHA or block page.
Then tell me: how many new, updated and rejected listings, and the top 3 great deals.
```

### Marketplace refresh prompt (about 10 minutes)

```text
Refresh the Marketplace Ioniqs for jelly-car using my own logged-in Chrome
(Claude in Chrome). Facebook blocks scripts, so do this by browsing only.
1. Open this search (radius is in km, 97 = 60 miles) and check the page says
   "Within 60 mi" of the location already set in Marketplace:
   https://www.facebook.com/marketplace/search?query=ioniq%205%20limited&minYear=2024&radius=97
   Don't use the Vehicles category search: it misses most Ioniqs. Scroll until
   no new Ioniq 5s appear.
2. Open every Ioniq 5 whose title says Limited or names no trim (the trim is
   often only in the description). Keep only Limited, 2024 or newer, under
   30,000 miles. For each, note: listing URL, price, miles, year, title (include
   "Limited"), city, distance if shown, exterior color.
3. Never save seller names, profile links, phone numbers or messages. Don't
   message anyone or click Interested.
4. Write dev/data/ioniq5/incoming/marketplace.json as
   {"collectedAt": "<today YYYY-MM-DD>", "records": [{"url": ..., "price": ...,
   "miles": ..., "year": ..., "title": ..., "location": ..., "distanceMiles": ...,
   "color": ...}]}.
5. Run `npm run marketplace` (merges and rebuilds; saved on this computer only).
If Facebook shows a login wall, CAPTCHA or security check, stop and tell me.
Then tell me how many were added or updated, and the best one.
```

### Hyundai dealer sites prompt (about 10 minutes, now and then)

```text
Scan the Hyundai dealers' own websites for jelly-car. Follow the "Hyundai dealer
sites" section of dev/docs/collecting.md: for each dealer in
dev/dealers.json run the dealersite snippet in your built-in browser,
save everything to dev/data/ioniq5/incoming/dealersite.json, then run
`npm run update`. Stop and tell me if a dealer shows a CAPTCHA or block page.
Then tell me: per dealer found or blocked, new / updated / rejected counts, and any
car only a dealer site had.
```
