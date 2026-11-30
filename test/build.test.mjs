import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assemble, validate } from "../scripts/build-data.mjs";

const fx = JSON.parse(readFileSync(new URL("./fixtures/ogn-jinx.json", import.meta.url)));
const input = () => ({
  groups: [fx.group],
  tcgByGroup: new Map([[24344, { products: fx.tcgProducts, prices: fx.tcgPrices }]]),
  cmSingles: fx.cmSingles, cmNonsingles: fx.cmNonsingles, cmPrices: fx.cmPrices,
});

test("assemble builds sets, cards, products and a consistent report", () => {
  const r = assemble(input());
  assert.equal(r.sets[0].code, "OGN");
  assert.equal(r.sets[0].cardCount, r.cards.length);
  assert.equal(r.report.ok, r.cards.filter((c) => c.cm.status === "ok").length);
  assert.equal(r.report.bySet.OGN.ok, r.report.ok);
  assert.ok(r.products.some((p) => p.source === "cm" && p.setId === 24344 && p.url.includes("cardmarket.com")));
  assert.ok(r.products.some((p) => p.source === "tcg"));
});

test("validate rejects empty data", () => {
  assert.throws(() => validate({ cards: [], sets: [] }));
});

test("validate rejects data where no card matched Cardmarket", () => {
  const cards = Array.from({ length: 1200 }, (_, i) => ({ id: i, cm: { status: "none" } }));
  const sets = Array.from({ length: 6 }, (_, i) => ({ id: i }));
  assert.throws(() => validate({ cards, sets }));
});

test("validate rejects data where matched cards have no prices (empty price file)", () => {
  const cards = Array.from({ length: 1200 }, (_, i) => ({ id: i, cm: { status: "ok", trend: null, trendFoil: null },
    tcg: { normal: { market: 1 }, foil: null } }));
  const sets = Array.from({ length: 6 }, (_, i) => ({ id: i }));
  assert.throws(() => validate({ cards, sets }), /Cardmarket prices/);
});

test("validate rejects data without TCGplayer prices", () => {
  const cards = Array.from({ length: 1200 }, (_, i) => ({ id: i, cm: { status: "ok", trend: 1, trendFoil: null },
    tcg: { normal: null, foil: null } }));
  const sets = Array.from({ length: 6 }, (_, i) => ({ id: i }));
  assert.throws(() => validate({ cards, sets }), /TCGplayer prices/);
});

test("each set gets an image: booster pack first, otherwise the priciest card", () => {
  const r = assemble(input());
  assert.match(r.sets[0].img, /_400w/);
  assert.equal(r.sets[0].img, r.products.find((p) => p.name === "Origins - Booster Pack").img);
  assert.equal(r.sets[0].imgKind, "pack");
  const noPack = assemble({ ...input(), tcgByGroup: new Map([[24344, {
    products: fx.tcgProducts.filter((p) => !/Booster/.test(p.name)), prices: fx.tcgPrices }]]) });
  assert.match(noPack.sets[0].img, /653098/); // Jinx Signature, the most expensive card
  assert.equal(noPack.sets[0].imgKind, "card");
  // a sealed bundle photo (not a booster pack) loses to card art
  const bundleOnly = assemble({ ...input(), tcgByGroup: new Map([[24344, {
    products: fx.tcgProducts.filter((p) => !/Booster/.test(p.name)).concat({ ...fx.tcgProducts.find((p) => /Booster Pack/.test(p.name)), productId: 5, name: "Origins - Gift Bundle" }),
    prices: fx.tcgPrices }]]) });
  assert.equal(bundleOnly.sets[0].imgKind, "card");
});

test("a card with no image in its own set borrows the same card's image from another set", () => {
  const promo = { groupId: 1, name: "Promo", abbreviation: "PRM", publishedOn: "2025-01-01T00:00:00" };
  const src = fx.tcgProducts.find((p) => p.productId === 652993);
  const promoCard = { ...src, productId: 1, groupId: 1, name: "Jinx, Rebel (Promo) (Serial Numbered)", imageCount: 0 };
  const r = assemble({ ...input(), groups: [fx.group, promo],
    tcgByGroup: new Map([[24344, { products: fx.tcgProducts, prices: fx.tcgPrices }], [1, { products: [promoCard], prices: [] }]]) });
  const c = r.cards.find((x) => x.id === 1);
  assert.equal(c.img, r.cards.find((x) => x.id === 652993).img);
  assert.equal(c.imgFromOther, true);
});

test("products carry both the lowest offer and the trend/market price", () => {
  const r = assemble(input());
  const cm = r.products.find((p) => p.source === "cm" && p.name === "Origins Booster");
  const pg = fx.cmPrices.find((x) => x.idProduct === 845728);
  assert.equal(cm.low, pg.low);
  assert.equal(cm.price, pg.trend);
  const tcg = r.products.find((p) => p.name === "Origins - Booster Pack");
  const tp = fx.tcgPrices.find((x) => x.productId === tcg.id);
  assert.equal(tcg.low, tp.lowPrice);
});
