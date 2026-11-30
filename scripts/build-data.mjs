// Daily data build: TCGCSV (catalog + TCGplayer prices) + Cardmarket public files → site/data/*.json
import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { fetchJson } from "./lib/fetch.mjs";
import { tcgGroupToData, normalizeName, VARIANT_RANK } from "./lib/tcg.mjs";
import { mapExpansions, attachCardmarket } from "./lib/cardmarket.mjs";

const TCG = "https://tcgcsv.com/tcgplayer/89";
const CM = "https://downloads.s3.cardmarket.com/productCatalog";
export const cmSearchUrl = (name) =>
  `https://www.cardmarket.com/it/Riftbound/Products/Search?searchString=${encodeURIComponent(name)}`;

// Set picture: the booster pack art; sets without packs use the most valuable card's art
// (bundle photos on white backgrounds look poor when zoomed). imgKind tells the UI how much to zoom.
function setImage(products, cards) {
  const pack = products.find((p) => p.img && /Booster Pack/i.test(p.name));
  if (pack) return { img: pack.img, imgKind: "pack" };
  const value = (c) => c.tcg.normal?.market ?? c.tcg.foil?.market ?? 0;
  const best = [...cards].filter((c) => c.img).sort((x, y) => value(y) - value(x))[0];
  if (best) return { img: best.img, imgKind: "card" };
  const any = products.find((p) => p.img);
  return { img: any?.img ?? null, imgKind: "product" };
}

export function assemble({ groups, tcgByGroup, cmSingles, cmNonsingles, cmPrices }) {
  const priceById = new Map(cmPrices.map((p) => [p.idProduct, p]));
  const cardsBySet = new Map(), products = [], sets = [];
  for (const g of groups) {
    const t = tcgByGroup.get(g.groupId);
    if (!t) continue;
    const d = tcgGroupToData(g, t.products, t.prices);
    cardsBySet.set(g.groupId, d.cards);
    products.push(...d.products);
    sets.push({ id: g.groupId, code: g.abbreviation, name: g.name, publishedOn: g.publishedOn, cardCount: d.cards.length,
      ...setImage(d.products, d.cards) });
  }
  // Still no picture (promos, serial-numbered prints): use the same card from another set, base version first.
  const plain = (n) => normalizeName(n.replace(/\s*\([^()]*\)/g, ""));
  const all = [...cardsBySet.values()].flat();
  const withImg = new Map();
  for (const c of [...all].sort((x, y) => VARIANT_RANK[x.variant] - VARIANT_RANK[y.variant])) {
    if (c.img && !c.imgFromOther && !withImg.has(plain(c.name))) withImg.set(plain(c.name), c.img);
  }
  for (const c of all) if (!c.img && withImg.has(plain(c.name))) { c.img = withImg.get(plain(c.name)); c.imgFromOther = true; }

  const expBySet = mapExpansions(cardsBySet, cmSingles);
  // Sets without their own expansion (promos) draw on every expansion no main set claimed.
  const used = new Set(expBySet.values());
  const pool = new Set(cmSingles.map((p) => p.idExpansion).filter((e) => !used.has(e)));
  for (const [setId, cards] of cardsBySet) {
    const exp = expBySet.get(setId);
    attachCardmarket(cards, exp != null ? { exp } : { pool }, cmSingles, priceById);
  }
  const setByExp = new Map([...expBySet].map(([s, e]) => [e, s]));
  for (const p of cmNonsingles) {
    products.push({ source: "cm", setId: setByExp.get(p.idExpansion) ?? null, name: p.name, img: null,
      url: cmSearchUrl(p.name), price: priceById.get(p.idProduct)?.trend || null, low: priceById.get(p.idProduct)?.low || null });
  }
  const cards = [...cardsBySet.values()].flat();
  const count = (list) => ({
    ok: list.filter((c) => c.cm.status === "ok").length,
    check: list.filter((c) => c.cm.status === "check").length,
    none: list.filter((c) => c.cm.status === "none").length,
  });
  const report = { generatedAt: new Date().toISOString(), cards: cards.length, ...count(cards), bySet: {} };
  for (const s of sets) report.bySet[s.code] = { cmExpansion: expBySet.get(s.id) ?? null, ...count(cardsBySet.get(s.id)) };
  sets.sort((a, b) => b.publishedOn.localeCompare(a.publishedOn));
  return { sets, cards, products, report };
}

export function validate({ cards, sets }) {
  if (cards.length < 1000) throw new Error(`Too few cards: ${cards.length}`);
  if (sets.length < 5) throw new Error(`Too few sets: ${sets.length}`);
  const ok = cards.filter((c) => c.cm.status === "ok").length;
  if (ok < cards.length * 0.5) throw new Error(`Only ${ok}/${cards.length} cards matched Cardmarket`);
  // An empty or broken price file still matches products, so check that prices actually arrived.
  const cmPriced = cards.filter((c) => c.cm.trend != null || c.cm.trendFoil != null).length;
  if (cmPriced < cards.length * 0.5) throw new Error(`Only ${cmPriced}/${cards.length} cards have Cardmarket prices`);
  const tcgPriced = cards.filter((c) => c.tcg?.normal?.market != null || c.tcg?.foil?.market != null).length;
  if (tcgPriced < cards.length * 0.5) throw new Error(`Only ${tcgPriced}/${cards.length} cards have TCGplayer prices`);
}

async function main() {
  const groups = (await fetchJson(`${TCG}/groups`)).results;
  const tcgByGroup = new Map();
  for (const g of groups) {
    tcgByGroup.set(g.groupId, {
      products: (await fetchJson(`${TCG}/${g.groupId}/products`)).results,
      prices: (await fetchJson(`${TCG}/${g.groupId}/prices`)).results,
    });
  }
  const result = assemble({
    groups, tcgByGroup,
    cmSingles: (await fetchJson(`${CM}/productList/products_singles_22.json`)).products,
    cmNonsingles: (await fetchJson(`${CM}/productList/products_nonsingles_22.json`)).products,
    cmPrices: (await fetchJson(`${CM}/priceGuide/price_guide_22.json`)).priceGuides,
  });
  validate(result);
  mkdirSync("site/data", { recursive: true });
  for (const k of ["sets", "cards", "products", "report"]) writeFileSync(`site/data/${k}.json`, JSON.stringify(result[k]));
  console.log(JSON.stringify(result.report, null, 1));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e); process.exit(1); });
