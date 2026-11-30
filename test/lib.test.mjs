import { test } from "node:test";
import assert from "node:assert/strict";
import { formatEur, formatUsd, effectiveCm, copyValue, filterCards, sortCards, setProgress, collectionRows } from "../site/lib.js";

const card = (id, cm = {}, extra = {}) => ({
  id, setId: 1, name: `Card ${id}`, number: `00${id}/298`, rarity: "Rare", type: "Unit", domain: ["Fury"], variant: "base",
  tcg: { normal: null, foil: { market: 3 } },
  cm: { id: 100 + id, trend: null, trendFoil: null, status: "ok", alternatives: [], ...cm }, ...extra,
});
const none = new Map();

test("formatEur shows a dash for missing prices", () => {
  assert.equal(formatEur(null), "—");
  assert.equal(formatUsd(null), "—");
  assert.match(formatEur(2.5), /2,50/);
});

test("copyValue never returns NaN on missing prices", () => {
  assert.equal(copyValue(card(1), 3, 2, none), 0);
});

test("copyValue uses trend for normal and trendFoil for foil copies", () => {
  assert.equal(copyValue(card(1, { trend: 2, trendFoil: 5 }), 1, 2, none), 12);
  assert.equal(copyValue(card(1, { trend: 2, trendFoil: null }), 0, 2, none), 4);
});

test("an override takes prices from the chosen Cardmarket alternative", () => {
  const c = card(1, { trend: 2, status: "check", alternatives: [{ id: 555, idExpansion: 9, trend: 40, trendFoil: 50 }] });
  const ov = new Map([[1, 555]]);
  assert.equal(effectiveCm(c, ov).trend, 40);
  assert.equal(effectiveCm(c, ov).status, "ok");
  assert.equal(copyValue(c, 1, 1, ov), 90);
  assert.equal(effectiveCm(c, none).trend, 2);
});

test("setProgress counts a foil-only copy as owned", () => {
  const cards = [card(1), card(2), card(3, {}, { setId: 2 })];
  const coll = new Map([[1, { qty: 0, qty_foil: 1 }]]);
  assert.deepEqual(setProgress(cards, 1, coll), { owned: 1, total: 2, pct: 50 });
  assert.equal(setProgress(cards, "all", coll).total, 3);
});

test("collectionRows keeps cards missing from the catalog", () => {
  const rows = collectionRows(new Map([[999, { qty: 2, qty_foil: 1 }]]), new Map());
  assert.deepEqual(rows, [{ card: null, cardId: 999, qty: 2, qty_foil: 1 }]);
});

test("filterCards filters by set, text, rarity, variant and ownership", () => {
  const cards = [card(1), card(2, {}, { name: "Jinx, Rebel", variant: "alt" }), card(3, {}, { setId: 2 })];
  const coll = new Map([[1, { qty: 1, qty_foil: 0 }]]);
  assert.deepEqual(filterCards(cards, { setId: 1, owned: "no" }, coll).map((c) => c.id), [2]);
  assert.deepEqual(filterCards(cards, { q: "jinx" }, coll).map((c) => c.id), [2]);
  assert.deepEqual(filterCards(cards, { variant: "alt" }, coll).map((c) => c.id), [2]);
  assert.deepEqual(filterCards(cards, { setId: "all", owned: "yes" }, coll).map((c) => c.id), [1]);
});

test("sortCards by price puts most expensive first and missing prices last", () => {
  const cards = [card(1, { trend: 1 }), card(2), card(3, { trend: 9 })];
  assert.deepEqual(sortCards(cards, "price").map((c) => c.id), [3, 1, 2]);
  assert.deepEqual(sortCards(cards, "number").map((c) => c.id), [1, 2, 3]);
});

test("checkBackup accepts a valid backup and rejects malformed ones", async () => {
  const { checkBackup } = await import("../site/lib.js");
  const good = { app: "riftbound-tracker", version: 1, collection: [{ card_id: 5, qty: 1, qty_foil: 0 }],
    overrides: [{ card_id: 5, cm_id: 9 }], binders: [{ name: "Wishlist", cards: [{ card_id: 5, foil: false, qty: 2 }] }] };
  assert.doesNotThrow(() => checkBackup(good));
  assert.throws(() => checkBackup({}));
  assert.throws(() => checkBackup({ ...good, collection: [{ card_id: 5, qty: -1, qty_foil: 0 }] }));
  assert.throws(() => checkBackup({ ...good, binders: [{ name: " ", cards: [] }] }));
  assert.throws(() => checkBackup({ ...good, binders: [{ name: "x", cards: [{ card_id: 5, foil: "no", qty: 1 }] }] }));
});

test("checkBackup returns only known fields and rejects duplicates and long names", async () => {
  const { checkBackup } = await import("../site/lib.js");
  const base = { app: "riftbound-tracker", version: 1, overrides: [], binders: [] };
  const clean = checkBackup({ ...base, collection: [{ card_id: 5, qty: 1, qty_foil: 0, note: "x", user_id: "u" }] });
  assert.deepEqual(clean.collection, [{ card_id: 5, qty: 1, qty_foil: 0 }]);
  assert.throws(() => checkBackup({ ...base, collection: [{ card_id: 5, qty: 1, qty_foil: 0 }, { card_id: 5, qty: 2, qty_foil: 0 }] }));
  assert.throws(() => checkBackup({ ...base, collection: [], binders: [{ name: "x".repeat(101), cards: [] }] }));
  assert.throws(() => checkBackup({ ...base, collection: [], binders: [{ name: "x", cards: [{ card_id: 1, foil: false, qty: 1 }, { card_id: 1, foil: false, qty: 2 }] }] }));
});

test("finishes offers only the printings that exist for a card", async () => {
  const { finishes } = await import("../site/lib.js");
  const t = (normal, foil) => ({ tcg: { normal, foil } });
  assert.deepEqual(finishes(t(null, { market: 2 })), ["qty_foil"]);
  assert.deepEqual(finishes(t({ market: 1 }, null)), ["qty"]);
  assert.deepEqual(finishes(t({ market: 1 }, { market: 2 })), ["qty", "qty_foil"]);
  assert.deepEqual(finishes(t(null, null)), ["qty", "qty_foil"]); // unknown: offer both
});

test("binderAvailable: copies owned minus copies already placed in any binder, per finish", async () => {
  const { binderAvailable } = await import("../site/lib.js");
  const coll = new Map([[7, { qty: 2, qty_foil: 1 }]]);
  const binders = [{ cards: [{ card_id: 7, foil: false, qty: 1 }] }, { cards: [{ card_id: 7, foil: false, qty: 1 }, { card_id: 7, foil: true, qty: 1 }] }];
  assert.equal(binderAvailable(7, false, coll, binders), 0);
  assert.equal(binderAvailable(7, true, coll, binders), 0);
  assert.equal(binderAvailable(7, false, coll, [{ cards: [] }]), 2);
  assert.equal(binderAvailable(8, false, coll, binders), 0); // not owned
  assert.equal(binderAvailable(7, false, new Map([[7, { qty: 1, qty_foil: 0 }]]), binders), 0); // never negative
});

test("checkBackup keeps the wishlist and accepts older backups without one", async () => {
  const { checkBackup } = await import("../site/lib.js");
  const base = { app: "riftbound-tracker", version: 1, collection: [], overrides: [], binders: [] };
  assert.deepEqual(checkBackup(base).wishlist, []);
  assert.deepEqual(checkBackup({ ...base, wishlist: [{ card_id: 4, x: 1 }] }).wishlist, [{ card_id: 4 }]);
  assert.throws(() => checkBackup({ ...base, wishlist: [{ card_id: 4 }, { card_id: 4 }] }));
  assert.throws(() => checkBackup({ ...base, wishlist: [{ card_id: "a" }] }));
});

test("matchScan finds the exact printing from the code and falls back to the name", async () => {
  const { matchScan } = await import("../site/lib.js");
  const sets = [{ id: 1, code: "OGN" }, { id: 2, code: "RAD" }];
  const mk = (id, setId, name, number) => ({ id, setId, name, baseName: name.replace(/ \(.*\)$/, ""), number });
  const cards = [mk(1, 1, "Jinx, Loose Cannon", "251/298"), mk(2, 1, "Jinx, Loose Cannon (Overnumbered)", "301/298"),
    mk(3, 1, "Jinx, Loose Cannon (Signature)", "301*/298"), mk(4, 1, "Jinx, Demolitionist (Alternate Art)", "030a/298"),
    mk(5, 2, "Ekko, Boy Who Shattered Time", "168/167")];
  // OCR noise: "•" read as "e", spaces around the slash
  assert.equal(matchScan("LEGEND JINX\nLoose Cannon\nOGN e 301* / 298 Sean Yang", cards, sets)[0].id, 3);
  assert.equal(matchScan("OGN • 30a/298", cards, sets)[0].id, 4);
  // code unreadable: the name still finds the card (all versions offered)
  const byName = matchScan("Boy Who Shattered Tme\nDisempower me", cards, sets).map((c) => c.id);
  assert.equal(byName[0], 5);
  assert.deepEqual(matchScan("Loose Cannon", cards, sets).map((c) => c.id).sort(), [1, 2, 3]);
  assert.deepEqual(matchScan("", cards, sets), []);
});

test("matchScan tolerates typical OCR slips: * read as %, O read as 0", async () => {
  const { matchScan } = await import("../site/lib.js");
  const sets = [{ id: 1, code: "OGN" }];
  const cards = [{ id: 3, setId: 1, name: "Jinx, Loose Cannon (Signature)", baseName: "Jinx, Loose Cannon", number: "301*/298" },
    { id: 9, setId: 1, name: "Sett, Kingpin (Alternate Art)", baseName: "Sett, Kingpin", number: "240a/298" }];
  assert.equal(matchScan("& OGN + 301%/298 + See", cards, sets)[0]?.id, 3);
  assert.equal(matchScan("0GN + 240a/298 Wild Rift", cards, sets)[0]?.id, 9);
});
