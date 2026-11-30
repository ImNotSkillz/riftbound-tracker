// Pure helpers shared by the UI (tested with node --test).
const eur = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const formatEur = (v) => (v == null ? "—" : eur.format(v));
export const formatUsd = (v) => (v == null ? "—" : usd.format(v));

export function effectiveCm(card, overrides) {
  const id = overrides.get(card.id);
  const alt = id != null && card.cm.alternatives.find((a) => a.id === id);
  return alt ? { ...card.cm, id: alt.id, trend: alt.trend, trendFoil: alt.trendFoil, low: null, avg30: null,
    lowFoil: null, avg30Foil: null, status: "ok", overridden: true } : card.cm;
}

export function copyValue(card, qty, qtyFoil, overrides) {
  const cm = effectiveCm(card, overrides);
  return qty * (cm.trend ?? 0) + qtyFoil * (cm.trendFoil ?? cm.trend ?? 0);
}

const owns = (coll, id) => { const e = coll.get(id); return !!e && e.qty + e.qty_foil > 0; };

export function filterCards(cards, f, coll) {
  const q = f.q?.trim().toLowerCase();
  return cards.filter((c) =>
    (!f.setId || f.setId === "all" || c.setId === f.setId) &&
    (!q || c.name.toLowerCase().includes(q)) &&
    (!f.rarity || c.rarity === f.rarity) &&
    (!f.type || c.type === f.type) &&
    (!f.domain || c.domain.includes(f.domain)) &&
    (!f.variant || c.variant === f.variant) &&
    (!f.owned || (f.owned === "yes") === owns(coll, c.id)));
}

const mainPrice = (c) => c.cm.trend ?? c.cm.trendFoil ?? null;
export function sortCards(cards, by) {
  const list = [...cards];
  if (by === "name") return list.sort((a, b) => a.name.localeCompare(b.name));
  if (by === "price") return list.sort((a, b) => (mainPrice(b) ?? -1) - (mainPrice(a) ?? -1));
  return list.sort((a, b) => a.setId - b.setId || a.number.localeCompare(b.number, "en", { numeric: true }));
}

export function setProgress(cards, setId, coll) {
  const list = setId === "all" ? cards : cards.filter((c) => c.setId === setId);
  const owned = list.filter((c) => owns(coll, c.id)).length;
  return { owned, total: list.length, pct: list.length ? Math.round((owned / list.length) * 100) : 0 };
}

export function collectionRows(coll, cardsById) {
  return [...coll].map(([cardId, e]) => ({ card: cardsById.get(cardId) ?? null, cardId, qty: e.qty, qty_foil: e.qty_foil }));
}

const isInt = (v, min) => Number.isInteger(v) && v >= min;
// Validates a backup and returns it with only known fields, so the import can't fail after deleting.
export function checkBackup(o) {
  const bad = (m) => { throw new Error("file di backup non valido: " + m); };
  const unique = (list, key, m) => { const s = new Set(list.map(key)); if (s.size !== list.length) bad(m + " duplicate"); };
  if (o?.app !== "riftbound-tracker" || o.version !== 1) bad("formato sconosciuto");
  if (!Array.isArray(o.collection) || !Array.isArray(o.overrides) || !Array.isArray(o.binders)) bad("sezioni mancanti");
  for (const r of o.collection) if (!isInt(r.card_id, 1) || !isInt(r.qty, 0) || !isInt(r.qty_foil, 0)) bad("collezione");
  for (const r of o.overrides) if (!isInt(r.card_id, 1) || !isInt(r.cm_id, 1)) bad("correzioni");
  unique(o.collection, (r) => r.card_id, "carte");
  unique(o.overrides, (r) => r.card_id, "correzioni");
  const wishlist = o.wishlist ?? []; // older backups have no wishlist
  if (!Array.isArray(wishlist)) bad("wishlist");
  for (const r of wishlist) if (!isInt(r.card_id, 1)) bad("wishlist");
  unique(wishlist, (r) => r.card_id, "wishlist");
  for (const b of o.binders) {
    if (typeof b.name !== "string" || !b.name.trim() || b.name.trim().length > 100 || !Array.isArray(b.cards)) bad("raccoglitori");
    for (const c of b.cards) if (!isInt(c.card_id, 1) || typeof c.foil !== "boolean" || !isInt(c.qty, 1)) bad("carte dei raccoglitori");
    unique(b.cards, (c) => c.card_id + ":" + c.foil, "carte nel raccoglitore");
  }
  return {
    collection: o.collection.map(({ card_id, qty, qty_foil }) => ({ card_id, qty, qty_foil })),
    overrides: o.overrides.map(({ card_id, cm_id }) => ({ card_id, cm_id })),
    binders: o.binders.map((b) => ({ name: b.name.trim(), cards: b.cards.map(({ card_id, foil, qty }) => ({ card_id, foil, qty })) })),
    wishlist: wishlist.map(({ card_id }) => ({ card_id })),
  };
}

// A physical copy sits in one binder only: owned copies of that finish minus those already placed in any binder.
export function binderAvailable(cardId, foil, coll, binders) {
  const e = coll.get(cardId), owned = e ? (foil ? e.qty_foil : e.qty) : 0;
  const placed = binders.reduce((s, b) => s + b.cards.filter((x) => x.card_id === cardId && x.foil === foil).reduce((t, x) => t + x.qty, 0), 0);
  return Math.max(0, owned - placed);
}

// Which copies can exist: TCGplayer lists a Normal and/or Foil printing; with no data, offer both.
export function finishes(card) {
  const n = !!card.tcg.normal, f = !!card.tcg.foil;
  return n && !f ? ["qty"] : f && !n ? ["qty_foil"] : ["qty", "qty_foil"];
}

// ---------- card scanner: match OCR text to catalog cards ----------
const scanWords = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").match(/[a-z']{3,}/g) ?? [];
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// The printed code ("OGN • 301*/298") pins the exact printing; the name (big, easier to read) is the fallback.
export function matchScan(text, cards, sets) {
  if (!text.trim()) return [];
  const setByCode = new Map(sets.map((s) => [s.code.toUpperCase(), s.id]));
  const exact = [];
  // OCR often reads the signature "*" as % or #, and the letter O as zero.
  for (const m of text.matchAll(/([A-Z0]{2,4})[^0-9\n]{0,4}?(\d{1,3})([a-z]?)\s*([*%#]?)\s*\/\s*\d{2,3}/g)) {
    const setId = setByCode.get(m[1].replace(/0/g, "O")), key = m[2].padStart(3, "0") + m[3] + (m[4] ? "*" : "");
    if (setId != null) exact.push(...cards.filter((c) => c.setId === setId && c.number.split("/")[0] === key && !exact.includes(c)));
  }
  const ocr = scanWords(text);
  const has = (t) => ocr.some((w) => w === t || (t.length >= 4 && lev(w, t) <= 1));
  const byName = cards.map((c) => {
    const tokens = scanWords(c.baseName);
    return { c, score: tokens.length ? tokens.filter(has).length / tokens.length : 0 };
  }).filter((x) => x.score >= 0.6 && !exact.includes(x.c)).sort((a, b) => b.score - a.score || a.c.id - b.c.id).map((x) => x.c);
  return [...exact, ...byName].slice(0, 8);
}
