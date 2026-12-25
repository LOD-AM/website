# Visitor statistics

The pages load a small script of [Umami](https://umami.is), self-hosted beside the reverse proxy. The server side
(services, proxy rule, set-up, backup) is in the owner's private repository `FFricke/reverse-proxy-tracking`; it also
holds the request statistics of triple.lod-am.net (GoAccess, from the proxy's log).

**How it reaches Umami.** The proxy passes exactly two addresses of lod-am.net to Umami: `/stats/script.js` and
`/stats/api/send`. So the pages contact no other host, and Umami's login isn't on the internet.

**What is recorded.** Page, referrer, browser, operating system, device type, screen size, language, and country,
region and city (looked up from the IP address on the server). No cookies; the IP address isn't stored. Visitors get a
pseudonym (hash of IP address and browser) that changes every day, so somebody who comes back tomorrow counts as new.
The script cuts off search terms and queries (`?q=`, `?query=`), doesn't count browsers that send "Do Not Track", and
only runs on lod-am.net. It reads (never writes) one local storage key, `umami.disabled`.

**How long.** One year (owner, 2026-12-24), for both statistics; the server deletes older data. `content/privacy.md` names
what is recorded and for how long: a change on the server that affects this needs a change there too.

## Switch on and off
`statistics.websiteId` in `_data/metadata.js` holds the website ID from Umami; while it is empty, no page has the script.
Set it once the server side runs (`https://lod-am.net/stats/script.js` gives 200), in the same merge as the text in
`content/privacy.md` (approved by the owner, 2026-12-24). `npm run check` fails if the statistics are on and the policy
doesn't name Umami or still says "no web analytics". When you empty the ID again, change the policy too.

To leave out your own visits, run `localStorage.setItem("umami.disabled", 1)` in the browser's console on lod-am.net.
