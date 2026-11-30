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
export function checkBackup(o) {
  const bad = (m) => { throw new Error("file di backup non valido: " + m); };
  if (o?.app !== "riftbound-tracker" || o.version !== 1) bad("formato sconosciuto");
  if (!Array.isArray(o.collection) || !Array.isArray(o.overrides) || !Array.isArray(o.binders)) bad("sezioni mancanti");
  for (const r of o.collection) if (!isInt(r.card_id, 1) || !isInt(r.qty, 0) || !isInt(r.qty_foil, 0)) bad("collezione");
  for (const r of o.overrides) if (!isInt(r.card_id, 1) || !isInt(r.cm_id, 1)) bad("correzioni");
  for (const b of o.binders) {
    if (typeof b.name !== "string" || !b.name.trim() || !Array.isArray(b.cards)) bad("raccoglitori");
    for (const c of b.cards) if (!isInt(c.card_id, 1) || typeof c.foil !== "boolean" || !isInt(c.qty, 1)) bad("carte dei raccoglitori");
  }
}
