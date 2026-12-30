# Essence reports service

Receives feedback from the report buttons in Astra and Allura, sorts it into
issues, and powers the private page at `/reports/` on the website.

- **Same complaint 30 times** becomes one issue with a count of 30.
- **New details** (a sentence no earlier report had) are listed on the issue.
- **One report with several problems** ("fix the lyrics, the shuffle button and the EQ") is split, and each part goes to its own area.
- **Summaries**: every issue gets an automatic summary; Cloudflare's free Workers AI also writes a short plain-English one as the issue grows.
- **Login**: one password, set by you, never stored in the code.

It runs on Cloudflare Workers with a D1 database, both free for this size.

## Set it up (from the Cloudflare dashboard, works on a phone)

1. In Cloudflare: **Workers & Pages → Create → Import a repository**, pick **Essence-Systems**.
2. Name it **essence-reports** (must match `name` in `wrangler.toml`). Under build settings set
   **Root directory** to `reports-service` and leave the deploy command as `npx wrangler deploy`. Deploy.
   The database is created by itself on the first deploy, and the tables on the first request.
3. Open the new Worker → **Settings → Variables and Secrets → Add** → type **Secret**,
   name `ADMIN_PASSWORD`, value = the password you want for the reports page.
4. Copy the Worker's address (like `https://essence-reports.yourname.workers.dev`) and paste it
   into `reports_api_url` in the website's `_config.yml` (no slash at the end), then push.

Every later push to `main` that changes `reports-service/` redeploys it.

### Or from a terminal

```bat
npm install
npx wrangler login
npx wrangler secret put ADMIN_PASSWORD
npx wrangler deploy
```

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

`app` is `astra`, `allura` or `launcher`. `app` and `message` are required. Full details for the apps are in `/api/reports.json` on the site.

## Change how reports are sorted

- Areas and their keywords: `src/areas.js`
- Splitting, matching and titles: `src/group.js` (`MATCH_THRESHOLD` controls how alike two reports must be to merge)
- Run the tests: `npm test`
- Try it on your computer: `npm run setup-local`, put `ADMIN_PASSWORD=anything` in a file named `.dev.vars`, then `npm run dev`, and open the site's `/reports/?api=http://localhost:8787`.

Changes go live with `npx wrangler deploy`.

## Project keys and the /v1 API

Other projects (like the Astra and Allura Claude projects) read reports with a project key
instead of the password. Make one on the reports page under **Project keys**: it is shown once,
only its hash is stored, and it only sees the apps you tick. Send it as `X-Essence-Key: ek_...`
or `Authorization: Bearer ek_...`.

Every reports-page call also works at `/v1/...` with a key: `whoami`, `stats`, `issues`,
`issues/<id>` (GET, PATCH, DELETE), `issues/<id>/merge`, `issues/<id>/resort`, `reports`,
`reports/<id>` (GET, DELETE), `pieces/<id>/move`. Making keys, exporting everything and
sorting unsorted reports stay with the reports page.

## Test reports

Add `"test": true` to a report to check it without saving it. The answer shows how it would
be split and sorted, and how long `extra` is.
