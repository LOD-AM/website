// Preview images for posts (planning#66): one 1200 x 630 card per published post, written at build
// time into <output>/img/og/<fileSlug>.png and named in the post's og:image. Title, series and date
// on the LOD-AM palette, with the logo; no other host is contacted. sharp renders the SVG, with the
// system's DejaVu Sans (on the CI runner and most Linux systems) or the next sans-serif font.
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import sharp from "sharp";
import series from "../_data/series.js";

export const CARD = { width: 1200, height: 630 };
const PAD = 80;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Greedy wrapping by an estimate of the bold font's average glyph width (about 0.6 em)
function wrap(text, size, width, maxLines) {
	const per = Math.floor(width / (size * 0.6));
	const lines = [];
	for (const word of text.split(/\s+/)) {
		const last = lines.at(-1);
		if (last !== undefined && (last + " " + word).length <= per) lines[lines.length - 1] = last + " " + word;
		else lines.push(word);
	}
	return lines.length <= maxLines ? lines : null;
}
function titleLines(title) {
	for (const size of [68, 60, 52, 46]) {
		const lines = wrap(title, size, CARD.width - 2 * PAD, 4);
		if (lines) return { size, lines };
	}
	const lines = wrap(title, 46, CARD.width - 2 * PAD, 99);
	return { size: 46, lines: [...lines.slice(0, 3), lines[3] + " …"] };
}

const readable = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function cardSvg({ title, date, part }, logo) {
	const { size, lines } = titleLines(title);
	const lead = Math.round(size * 1.18);
	const top = 300 - ((lines.length - 1) * lead) / 2;   // centred between the header and the footer lines
	const font = `font-family="DejaVu Sans, Verdana, Arial, sans-serif"`;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.width}" height="${CARD.height}" viewBox="0 0 ${CARD.width} ${CARD.height}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4A3F32"/><stop offset="1" stop-color="#2E251C"/></linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <rect x="0" y="${CARD.height - 14}" width="100%" height="14" fill="#A9472F"/>
  <image x="${PAD}" y="52" width="76" height="76" href="data:image/svg+xml;base64,${logo}"/>
  <text x="${PAD + 96}" y="102" ${font} font-size="30" font-weight="bold" fill="#F5F0E6">LOD-AM<tspan dx="16" font-size="24" font-weight="normal" fill="#9DC688" letter-spacing="2">BLOG</tspan></text>
  ${lines.map((l, i) => `<text x="${PAD}" y="${Math.round(top + i * lead + size * 0.35)}" ${font} font-size="${size}" font-weight="bold" fill="#F5F0E6">${esc(l)}</text>`).join("\n  ")}
  ${part ? `<text x="${PAD}" y="${CARD.height - 92}" ${font} font-size="28" fill="#E6B85C">${esc(part)}</text>` : ""}
  <text x="${PAD}" y="${CARD.height - 50}" ${font} font-size="26" fill="rgba(245,240,230,0.8)">${esc(readable(date))} · lod-am.net</text>
</svg>`;
}

// The published posts with what their card shows
export function postCards(blogDir = "content/blog") {
	const cards = [];
	for (const f of readdirSync(blogDir).filter((f) => f.endsWith(".md"))) {
		const { data } = matter(readFileSync(path.join(blogDir, f), "utf8"));
		if (data.draft || data.permalink) continue;
		const slug = f.slice(0, -3);
		const s = series.find((x) => x.parts.includes(slug));
		cards.push({ slug, title: data.title, date: data.date, part: s ? `Part ${s.parts.indexOf(slug) + 1} of ${s.parts.length} · ${s.title}` : "" });
	}
	return cards;
}

export async function writePostCards(outputDir) {
	const logo = readFileSync("public/img/logo.svg").toString("base64");
	const dir = path.join(outputDir, "img", "og");
	mkdirSync(dir, { recursive: true });
	const cards = postCards();
	await Promise.all(cards.map((c) => sharp(Buffer.from(cardSvg(c, logo))).png({ compressionLevel: 9, palette: true, quality: 90 }).toFile(path.join(dir, `${c.slug}.png`))));
	return cards.length;
}
