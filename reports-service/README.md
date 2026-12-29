# Essence reports service

Receives feedback from the report buttons in Astra and Allura, sorts it into
issues, and powers the private page at `/reports/` on the website.

- **Same complaint 30 times** becomes one issue with a count of 30.
- **New details** (a sentence no earlier report had) are listed on the issue.
- **One report with several problems** ("fix the lyrics, the shuffle button and the EQ") is split, and each part goes to its own area.
- **Summaries**: every issue gets an automatic summary; Cloudflare's free Workers AI also writes a short plain-English one as the issue grows.
- **Login**: one password, set by you, never stored in the code.

It runs on Cloudflare Workers with a D1 database, both free for this size.

## Set it up (about 10 minutes, once)

You need a free Cloudflare account (https://dash.cloudflare.com/sign-up) and Node.js.
Open a terminal in this `reports-service` folder and run:

```bat
npm install
npx wrangler login
npx wrangler d1 create essence-reports
```

The last command prints a `database_id`. Paste it into `wrangler.toml` where it says
`PASTE-DATABASE-ID-HERE`. Then:

```bat
npx wrangler d1 execute essence-reports --remote --file=schema.sql
npx wrangler secret put ADMIN_PASSWORD
npx wrangler deploy
```

`secret put` asks you to type the password for the reports page.
`deploy` prints the service's address, like `https://essence-reports.yourname.workers.dev`.

Last step: paste that address into `reports_api_url` in the website's `_config.yml`
(no slash at the end) and push. The reports page and `/api/reports.json` switch on by themselves.

### Optional: get pinged on new reports

```bat
npx wrangler secret put NOTIFY_WEBHOOK
```

Paste a Discord channel webhook URL, or an ntfy.sh topic URL (for phone notifications), then `npx wrangler deploy` again.

## How apps send a report

`POST {reports_api_url}/report` with JSON:

```json
{ "app": "astra", "message": "The shuffle button is broken", "type": "bug", "version": "1.2.4", "platform": "Windows 11" }
```

`app` and `message` are required. Full details for the apps are in `/api/reports.json` on the site.

## Change how reports are sorted

- Areas and their keywords: `src/areas.js`
- Splitting, matching and titles: `src/group.js` (`MATCH_THRESHOLD` controls how alike two reports must be to merge)
- Run the tests: `npm test`
- Try it on your computer: `npm run setup-local`, put `ADMIN_PASSWORD=anything` in a file named `.dev.vars`, then `npm run dev`, and open the site's `/reports/?api=http://localhost:8787`.

Changes go live with `npx wrangler deploy`.
