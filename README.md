# jelly-car

Finds good deals on a used Hyundai Ioniq 5 Limited and ranks them with one simple score.

It makes two pages:

- **Public page** (`docs/index.html`): a read-only deal list. Dealer cars only.
- **Private page** (`dev/index.html`): the same cars plus how far away they are, private
  sellers, stars and notes on what you checked. It stays on your computer.

Plain TypeScript, no runtime dependencies, no accounts, no API keys. The search is set up for
the Denver area; the dealer list is in `dev/dealers.json`.

## Run it

You need Node 22.13 or newer. Run every `npm` command from `dev/`.

1. `cd dev && npm install`
2. Copy `dev/config.example.json` to `dev/config.local.json` and set your radius.
3. Put your ZIP in a file named `.env` in the main folder: `ZIP=00000`
4. `npm start` opens the private page at http://127.0.0.1:5177

It starts empty. [`dev/docs/collecting.md`](dev/docs/collecting.md) shows how to fill it, with
prompts to paste into Claude Code.

| Command | What it does |
|---|---|
| `npm start` | Opens the private page and saves your marks on this computer |
| `npm run update` | Adds newly collected dealer cars, rebuilds both pages, publishes the public one (`-- --no-sync` skips publishing) |
| `npm run marketplace` | Adds collected private-seller cars, rebuilds the private page |
| `npm run build` | Rebuilds both pages |
| `npm run bundle -- autotrader` | Prints the snippet that reads a site in a browser tab |
| `npm run typecheck` | Checks the TypeScript |
| `npm run pii-check` | Looks for your ZIP, emails and your own private terms in staged files (`-- --all` for all) |
| `npm run guards` | Installs the two git hooks |

`npm start -- --lan` also shows the page to other devices on your own network. Never use it on public Wi-Fi.

## Where your data lives

Your data never goes into git:

- `dev/data/`: listings, private-seller cars, your marks and stars. **This is the only copy, so back it up.**
- `dev/data/ioniq5/dealer-distances.json` (optional): miles to each dealer, by its key in `dev/dealers.json`, such as `{ "some-dealer": 40 }`
- `.env` and `dev/config.local.json`: your ZIP, search settings and private terms

## How the public page is published

GitHub Pages serves the `docs` folder of branch `main`.

`npm run update` builds the page, checks it, then commits and pushes that one file. The check
looks for your ZIP, emails, distances, private terms and local file names. If it finds one, or
can't run, nothing is committed or pushed and it tells you why.

## The two git hooks

Install them once per clone: `cd dev && npm run guards`

- **Before a commit:** refuses any file that is not on the public list
  (`dev/src/lib/public-paths.ts`), personal info, and a public page that fails its check.
- **Before a push:** allows only this repo's own `main`. Refuses force pushes, deletes and
  tags, and any commit that ever held a private file.

Add your own private terms (name, street, phone) to `piiTerms` in `dev/config.local.json`.

## Rules for car sites

- Collect in a real browser, like a person would. No scripts that log in or scrape.
- Stop at a CAPTCHA, login wall or block page. Never work around it.
- Never save a private seller's name or contact details, and never message anyone.

## How the score works (0-90)

| Points | For |
|---|---|
| up to 45 | Price against the median of tracked cars |
| up to 25 | Low miles |
| 15 | Hyundai Certified |
| 5 | 2025 or newer |

50 or more is a great deal. The full checklist is in [`dev/docs/deal-criteria.md`](dev/docs/deal-criteria.md).

## Add a source

1. Write `dev/src/browser/parse-<site>.ts` (parsing only, type-only imports) and
   `dev/src/browser/<site>-run.ts` (has `run()`, returns `{ collectedAt, blocked, records }`).
2. Add the site to `dev/src/sources/index.ts`, `dev/src/cli/bundle.ts` and `dev/docs/collecting.md`.

## Checks

From `dev/`, run each file in `scripts/` with `node --experimental-strip-types --no-warnings scripts/<file>`.

## Credits

Icons are adapted from [Lucide](https://lucide.dev) (ISC license).
