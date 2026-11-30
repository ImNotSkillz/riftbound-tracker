import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tcgGroupToData } from "../scripts/lib/tcg.mjs";
import { mapExpansions, attachCardmarket } from "../scripts/lib/cardmarket.mjs";

const load = () => JSON.parse(readFileSync(new URL("./fixtures/ogn-jinx.json", import.meta.url)));
const setup = (mutate = (fx) => fx) => {
  const fx = mutate(load());
  const { cards } = tcgGroupToData(fx.group, fx.tcgProducts, fx.tcgPrices);
  const prices = new Map(fx.cmPrices.map((p) => [p.idProduct, p]));
  return { fx, cards, prices, byId: (id) => cards.find((c) => c.id === id) };
};

test("mapExpansions maps OGN to Cardmarket expansion 6286", () => {
  const { fx, cards } = setup();
  assert.equal(mapExpansions(new Map([[24344, cards]]), fx.cmSingles).get(24344), 6286);
});

test("variants of the same name are matched in idProduct order", () => {
  const { fx, cards, prices, byId } = setup();
  attachCardmarket(cards, 6286, fx.cmSingles, prices);
  assert.equal(byId(653049).cm.id, 847451); // base
  assert.equal(byId(653097).cm.id, 847503); // overnumbered
  assert.equal(byId(653098).cm.id, 847504); // signature
  for (const id of [653049, 653097, 653098]) assert.equal(byId(id).cm.status, "ok");
  assert.equal(byId(652802).cm.id, 847146);
  assert.equal(byId(652803).cm.id, 847147);
  assert.equal(byId(653098).cm.trend, 564.01);
});

test("different number of versions marks the whole name group 'check'", () => {
  const { fx, cards, prices, byId } = setup((fx) => {
    fx.cmSingles.push({ idProduct: 999999, name: "Jinx, Demolitionist", idExpansion: 6286 });
    return fx;
  });
  attachCardmarket(cards, 6286, fx.cmSingles, prices);
  assert.equal(byId(652802).cm.status, "check");
  assert.equal(byId(652803).cm.status, "check");
  assert.ok(byId(652802).cm.alternatives.length >= 1);
});

test("price far from TCGplayer marks the card 'check'", () => {
  const { fx, cards, prices, byId } = setup();
  const p = prices.get(847504);
  prices.set(847504, { ...p, trend: p.trend * 10, "trend-foil": p["trend-foil"] * 10 });
  attachCardmarket(cards, 6286, fx.cmSingles, prices);
  assert.equal(byId(653098).cm.status, "check");
  assert.equal(byId(653049).cm.status, "ok");
});

test("set without Cardmarket expansion gets status 'none' and null prices", () => {
  const { fx, cards, prices } = setup();
  attachCardmarket(cards, undefined, fx.cmSingles, prices);
  for (const c of cards) {
    assert.equal(c.cm.status, "none");
    assert.equal(c.cm.trend, null);
  }
  // alternatives from other expansions still allow a manual fix
  const alt = cards.find((c) => c.id === 653049).cm.alternatives;
  assert.ok(alt.length >= 1);
  assert.ok(alt.every((a) => a.trend === null || typeof a.trend === "number"));
});
