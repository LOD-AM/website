// Version of the CSS/JS the pages load, appended to their URLs (?v=...), so browsers load the new
// files after a deploy instead of a cached old copy (owner, 2026-11-19: the map marker was not
// visible with an old cached theme.css). A short hash of the contents of all of them, also of the
// packages' files: after a package update, old and new files must not be mixed.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { assets } from "../_config/assets.js";

const h = createHash("sha256");
for (const [address, source] of Object.entries(assets)) h.update(`${address}\0`).update(readFileSync(source));
export default h.digest("hex").slice(0, 10);
