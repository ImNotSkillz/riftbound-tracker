import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeName, baseName, parseNumber, variantOf, tcgGroupToData } from "../scripts/lib/tcg.mjs";

const fx = JSON.parse(readFileSync(new URL("./fixtures/ogn-jinx.json", import.meta.url)));

test("parseNumber reads letter, signature and total", () => {
  assert.deepEqual(parseNumber("030a/298"), { num: 30, letter: "a", sig: false, total: 298 });
  assert.equal(parseNumber("301*/298").sig, true);
  assert.equal(parseNumber("abc"), null);
});

test("variantOf classifies base/alt/over/sig", () => {
  assert.equal(variantOf(parseNumber("030/298")), "base");
  assert.equal(variantOf(parseNumber("030a/298")), "alt");
  assert.equal(variantOf(parseNumber("301/298")), "over");
  assert.equal(variantOf(parseNumber("301*/298")), "sig");
});

test("baseName strips variant suffix, normalizeName folds case/quotes/spaces", () => {
  assert.equal(baseName("Jinx, Loose Cannon (Signature)"), "Jinx, Loose Cannon");
  assert.equal(normalizeName("  Kai’Sa,  Survivor "), "kai'sa, survivor");
  assert.equal(normalizeName("Pokémon"), "pokemon");
});

test("tcgGroupToData splits cards and products with prices", () => {
  const { cards, products } = tcgGroupToData(fx.group, fx.tcgProducts, fx.tcgPrices);
  const sig = cards.find((c) => c.id === 653098);
  assert.equal(sig.variant, "sig");
  assert.equal(sig.tcg.foil.market, 1510.25);
  assert.equal(sig.tcg.normal, null);
  assert.equal(sig.rarity, "Showcase");
  assert.equal(sig.baseName, "Jinx, Loose Cannon");
  assert.equal(sig.setId, 24344);
  assert.ok(products.some((p) => p.name === "Origins - Booster Pack"));
  assert.ok(!cards.some((c) => c.name === "Origins - Booster Pack"));
  assert.ok(cards.every((c) => !c.img.includes("_200w")));
  assert.ok(!sig.text.includes("<"));
});

test("cards without a TCGplayer image borrow another version's image", () => {
  const products = fx.tcgProducts.map((p) => (p.productId === 653098 ? { ...p, imageCount: 0 } : p));
  const { cards } = tcgGroupToData(fx.group, products, fx.tcgPrices);
  const sig = cards.find((c) => c.id === 653098);
  assert.equal(sig.img, cards.find((c) => c.id === 653097).img); // overnumbered shares the signature art
  assert.equal(sig.imgFromOther, true);
  assert.equal(cards.find((c) => c.id === 653097).imgFromOther, undefined);
});

test("a card with no image and no sibling gets img null", () => {
  const products = fx.tcgProducts.filter((p) => p.productId === 652993).map((p) => ({ ...p, imageCount: 0 }));
  const { cards } = tcgGroupToData(fx.group, products, fx.tcgPrices);
  assert.equal(cards[0].img, null);
});
