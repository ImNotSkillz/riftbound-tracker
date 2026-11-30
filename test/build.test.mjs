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
