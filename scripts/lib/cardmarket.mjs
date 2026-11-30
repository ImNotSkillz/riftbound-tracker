// Matching Cardmarket public price files to TCGplayer cards.
// Cardmarket names don't distinguish variants, so versions sharing a name are paired by order:
// Cardmarket idProduct ascending <-> TCGplayer base → alt art → overnumbered → signature.
import { normalizeName, baseName, VARIANT_RANK } from "./tcg.mjs";

const key = (name) => normalizeName(baseName(name));
const MAX_ALTERNATIVES = 12;

export function mapExpansions(cardsBySet, cmSingles) {
  const namesByExp = new Map();
  for (const p of cmSingles) {
    if (!namesByExp.has(p.idExpansion)) namesByExp.set(p.idExpansion, new Set());
    namesByExp.get(p.idExpansion).add(key(p.name));
  }
  const result = new Map();
  for (const [setId, cards] of cardsBySet) {
    const names = new Set(cards.map((c) => key(c.name)));
    let best, bestCount = 0;
    for (const [exp, expNames] of namesByExp) {
      let n = 0;
      for (const k of names) if (expNames.has(k)) n++;
      if (n > bestCount) [best, bestCount] = [exp, n];
    }
    if (names.size && bestCount / names.size >= 0.5) result.set(setId, best);
  }
  return result;
}

const prices = (pg) => ({
  trend: pg?.trend ?? null, low: pg?.low ?? null, avg30: pg?.avg30 ?? null,
  trendFoil: pg?.["trend-foil"] ?? null, lowFoil: pg?.["low-foil"] ?? null, avg30Foil: pg?.["avg30-foil"] ?? null,
});

function outOfRange(card, cm) {
  const tcg = card.tcg.normal?.market ?? card.tcg.foil?.market ?? null;
  const eur = card.tcg.normal ? cm.trend : cm.trendFoil ?? cm.trend;
  if (tcg == null || eur == null || tcg < 1 || eur < 1) return false;
  const r = eur / tcg;
  return r < 0.2 || r > 5;
}

export function attachCardmarket(cards, idExpansion, cmSingles, cmPriceById) {
  const allByName = new Map();
  for (const p of [...cmSingles].sort((a, b) => a.idProduct - b.idProduct)) {
    const k = key(p.name);
    if (!allByName.has(k)) allByName.set(k, []);
    allByName.get(k).push(p);
  }
  const groups = new Map();
  for (const c of cards) {
    const k = key(c.name);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  for (const [k, group] of groups) {
    const all = allByName.get(k) ?? [];
    const cmList = idExpansion == null ? [] : all.filter((p) => p.idExpansion === idExpansion);
    group.sort((a, b) => VARIANT_RANK[a.variant] - VARIANT_RANK[b.variant] || a.number.localeCompare(b.number));
    const countMismatch = cmList.length !== group.length;
    group.forEach((card, i) => {
      const p = cmList[i];
      const cm = p ? { id: p.idProduct, ...prices(cmPriceById.get(p.idProduct)), status: "ok" }
                   : { id: null, ...prices(null), status: "none" };
      if (p && (countMismatch || outOfRange(card, cm))) cm.status = "check";
      cm.alternatives = all.length > 1 || cm.status !== "ok"
        ? all.slice(0, MAX_ALTERNATIVES).map((a) => {
            const pg = prices(cmPriceById.get(a.idProduct));
            return { id: a.idProduct, idExpansion: a.idExpansion, trend: pg.trend, trendFoil: pg.trendFoil };
          })
        : [];
      card.cm = cm;
    });
  }
}
