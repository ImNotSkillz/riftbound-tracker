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

test("mapExpansions is one-to-one and needs mutual overlap", () => {
  const c = (setId, name) => ({ setId, name, number: "1/1", variant: "base" });
  const main = ["A", "B", "C", "D"].map((n) => c(1, n));
  const promo = [c(2, "A"), c(2, "X"), c(2, "Y"), c(2, "Z")];
  const cm = [
    ...["A", "B", "C", "D"].map((n, i) => ({ idProduct: i + 1, name: n, idExpansion: 10 })),
    ...["A", "B", "C"].map((n, i) => ({ idProduct: i + 20, name: n, idExpansion: 11 })),
  ];
  const m = mapExpansions(new Map([[1, main], [2, promo]]), cm);
  assert.equal(m.get(1), 10);
  assert.equal(m.has(2), false);
});

test("variants of the same name are matched in idProduct order", () => {
  const { fx, cards, prices, byId } = setup();
  attachCardmarket(cards, { exp: 6286 }, fx.cmSingles, prices);
  assert.equal(byId(653049).cm.id, 847451); // base
  assert.equal(byId(653097).cm.id, 847503); // overnumbered
  assert.equal(byId(653098).cm.id, 847504); // signature
  for (const id of [653049, 653097, 653098]) assert.equal(byId(id).cm.status, "ok");
  assert.equal(byId(652802).cm.id, 847146);
  assert.equal(byId(652803).cm.id, 847147);
  assert.equal(byId(653098).cm.trend, 564.01);
});

test("extra later Cardmarket versions are ignored: first N by idProduct are paired", () => {
  const { fx, cards, prices, byId } = setup((fx) => {
    fx.cmSingles.push({ idProduct: 999999, name: "Jinx, Demolitionist", idExpansion: 6286 });
    return fx;
  });
  attachCardmarket(cards, { exp: 6286 }, fx.cmSingles, prices);
  assert.equal(byId(652802).cm.id, 847146);
  assert.equal(byId(652803).cm.id, 847147);
  assert.equal(byId(652802).cm.status, "ok");
  assert.ok(byId(652802).cm.alternatives.some((a) => a.id === 999999));
});

test("fewer Cardmarket versions than TCGplayer marks the whole name group 'check'", () => {
  const { fx, cards, prices, byId } = setup((fx) => {
    fx.cmSingles = fx.cmSingles.filter((p) => p.idProduct !== 847147);
    return fx;
  });
  attachCardmarket(cards, { exp: 6286 }, fx.cmSingles, prices);
  assert.equal(byId(652802).cm.status, "check");
  assert.equal(byId(652803).cm.status, "check");
});

test("a zero Cardmarket price means no data and becomes null", () => {
  const { fx, cards, prices, byId } = setup();
  prices.set(847504, { ...prices.get(847504), trend: 0 });
  attachCardmarket(cards, { exp: 6286 }, fx.cmSingles, prices);
  assert.equal(byId(653098).cm.trend, null);
});

test("promo pool: unique name is paired, ambiguous name must be chosen by hand", () => {
  const { fx, cards, prices, byId } = setup();
  // pool of non-main expansions: 6322 has one "Jinx, Loose Cannon" and two "Jinx, Rebel"
  attachCardmarket(cards, { pool: new Set([6322]) }, fx.cmSingles, prices);
  const rebel = byId(652993);
  assert.equal(rebel.cm.status, "check");
  assert.equal(rebel.cm.id, null);
  assert.equal(rebel.cm.trend, null);
  assert.ok(rebel.cm.alternatives.length >= 2);
});

test("price far from TCGplayer marks the card 'check'", () => {
  const { fx, cards, prices, byId } = setup();
  const p = prices.get(847504);
  prices.set(847504, { ...p, trend: p.trend * 100, "trend-foil": p["trend-foil"] * 100 });
  attachCardmarket(cards, { exp: 6286 }, fx.cmSingles, prices);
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

test("alternatives list the card's own expansion first, so the right one is never cut", () => {
  const { fx, cards, prices, byId } = setup((fx) => {
    for (let i = 1; i <= 25; i++) fx.cmSingles.push({ idProduct: i, name: "Jinx, Loose Cannon", idExpansion: 7000 });
    return fx;
  });
  attachCardmarket(cards, { exp: 6286 }, fx.cmSingles, prices);
  const ids = byId(653098).cm.alternatives.map((a) => a.id);
  assert.deepEqual(ids.slice(0, 3), [847451, 847503, 847504]);
});

test("pool is not used for a set whose names are mostly not on Cardmarket (new set)", () => {
  const { fx, prices } = setup();
  const c = (id, name) => ({ id, setId: 1, name, number: `00${id}/9`, variant: "base", tcg: { normal: null, foil: { market: 50 } } });
  const fresh = [c(1, "Jinx, Loose Cannon"), c(2, "Brand New A"), c(3, "Brand New B"), c(4, "Brand New C")];
  attachCardmarket(fresh, { pool: new Set([6322]) }, fx.cmSingles, prices);
  assert.equal(fresh[0].cm.status, "none");
  assert.equal(fresh[0].cm.id, null);
});
