// Parsing of TCGCSV (TCGplayer mirror) data into cards and sealed products.

export const VARIANT_RANK = { base: 0, alt: 1, over: 2, sig: 3 };

export const normalizeName = (s) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’‘`]/g, "'")
    .toLowerCase().replace(/\s+/g, " ").trim();

export const baseName = (name) => name.replace(/\s*\([^()]*\)\s*$/, "");

export function parseNumber(n) {
  const m = /^(\d+)([a-z]?)(\*?)\/(\d+)$/.exec(n ?? "");
  return m && { num: +m[1], letter: m[2], sig: m[3] === "*", total: +m[4] };
}

export function variantOf(p) {
  if (p.sig) return "sig";
  if (p.letter) return "alt";
  return p.num > p.total ? "over" : "base";
}

const price = (p) => p && { market: p.marketPrice ?? null, low: p.lowPrice ?? null, mid: p.midPrice ?? null };
const num = (v) => (v == null || v === "" || isNaN(+v) ? null : +v);

export function tcgGroupToData(group, products, prices) {
  const byId = new Map();
  for (const p of prices) (byId.get(p.productId) ?? byId.set(p.productId, {}).get(p.productId))[p.subTypeName] = p;
  const cards = [], out = [];
  for (const p of products) {
    const ext = Object.fromEntries((p.extendedData ?? []).map((e) => [e.name, e.value]));
    const pr = byId.get(p.productId) ?? {};
    const img = p.imageCount === 0 ? null : p.imageUrl?.replace("_200w", "_400w") ?? null; // imageCount 0 → CDN answers 403
    const parsed = parseNumber(ext.Number);
    if (!ext.Number) {
      out.push({ source: "tcg", id: p.productId, setId: group.groupId, name: p.name, img, url: p.url, low: pr.Normal?.lowPrice ?? null,
        price: pr.Normal?.marketPrice ?? pr.Normal?.midPrice ?? null });
      continue;
    }
    cards.push({
      id: p.productId, setId: group.groupId, name: p.name, baseName: baseName(p.name),
      number: ext.Number, variant: parsed ? variantOf(parsed) : "base",
      rarity: ext.Rarity ?? null, type: ext["Card Type"] ?? null,
      domain: ext.Domain ? ext.Domain.split(";") : [],
      text: (ext.Description ?? "").replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, ""),
      energy: num(ext["Energy Cost"]), power: num(ext["Power Cost"]), might: num(ext.Might),
      img, tcgUrl: p.url,
      tcg: { normal: price(pr.Normal) ?? null, foil: price(pr.Foil) ?? null },
    });
  }
  fillMissingImages(cards);
  return { cards, products: out };
}

// TCGplayer has no picture for some printings (often signatures and tokens): show another version of the same card.
function fillMissingImages(cards) {
  for (const c of cards) {
    if (c.img) continue;
    const order = c.variant === "sig" ? ["over", "alt", "base"] : ["base", "alt", "over", "sig"];
    const sib = order.map((v) => cards.find((o) => o.img && o.variant === v && o.baseName === c.baseName)).find(Boolean);
    if (sib) { c.img = sib.img; c.imgFromOther = true; }
  }
}
