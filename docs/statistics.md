# Visitor statistics

| What | Tool | Where to look (home network only) |
|---|---|---|
| Pages of lod-am.net | [Umami](https://umami.is), a small script on every page | `http://<proxy VM>:3000` |
| Requests to triple.lod-am.net | [GoAccess](https://goaccess.io), reads the proxy's log | `http://<proxy VM>:3001` |

Umami can't see the endpoint: SPARQL clients don't run scripts. Both run beside Nginx Proxy Manager
([`statistics/compose.yml`](statistics/compose.yml)).

**How it reaches Umami.** The proxy passes exactly two addresses of lod-am.net to Umami:
`/stats/script.js` and `/stats/api/send` ([`statistics/npm-advanced.conf`](statistics/npm-advanced.conf)).
So the pages still contact no other host, no extra subdomain or certificate is needed, and Umami's login
isn't on the internet.

**What is recorded.** Page, referrer, browser, operating system, device type, screen size, language, and country,
region and city (looked up from the IP address on the server). No cookies; the IP address isn't stored. Visitors get a
pseudonym (hash of IP address and browser) that changes every day (`SALT_ROTATION`), so somebody who comes back
tomorrow counts as new. The script cuts off search terms and queries (`?q=`, `?query=`), doesn't count browsers that
send "Do Not Track", and only runs on lod-am.net. It reads (never writes) one local storage key, `umami.disabled`.

**How long.** One year (owner, 2026-12-24): the service `umami-cleanup` deletes older visitor data every day, GoAccess
keeps 365 days. `content/privacy.md` names these periods; change both together.

## Set up
1. **Proxy VM:** copy the five services of `statistics/compose.yml` into the compose file of Nginx Proxy Manager.
   Check that `./data/logs` is its logs folder. In `.env` beside it (never in git):
   ```
   UMAMI_DB_PASSWORD=<openssl rand -hex 32>
   UMAMI_APP_SECRET=<openssl rand -hex 32>
   TRIPLE_LOG=proxy-host-<id>_access.log
   ```
   The id: `grep -l triple.lod-am.net data/logs/proxy-host-*_access.log`. Then `docker compose up -d`.
2. **Umami:** open `http://<proxy VM>:3000`, log in with `admin` / `umami`, **change the password**, add the website
   `lod-am.net` and copy its website ID.
3. **Nginx Proxy Manager:** proxy host lod-am.net → Advanced → paste `statistics/npm-advanced.conf`.
   Check: `curl -I https://lod-am.net/stats/script.js` gives 200, `https://lod-am.net/stats/` the site's 404 page.
4. **Website, in one pull request:** `content/privacy.md` describes the statistics (text approved by the
   owner, 2026-12-24), and `statistics.websiteId` in
   `_data/metadata.js` gets the ID. `npm run check` fails if the statistics are on and the policy doesn't name Umami
   or still says "no web analytics".

To switch it off, empty `websiteId`. To leave out your own visits, run `localStorage.setItem("umami.disabled", 1)` in the
browser's console on lod-am.net.

## Good to know
- **Backup:** Umami's data is in `umami-db/`; a copy: `docker compose exec umami-db pg_dump -U umami umami > umami.sql`.
  Copies hold visitor data too: delete those older than a year.
- **GoAccess** groups all queries of an address (`--no-query-string`), stores shortened IP addresses and keeps 365 days.
  It counts scripts and bots too. The proxy's log is rotated weekly, so up to 15 minutes a week are missing.
