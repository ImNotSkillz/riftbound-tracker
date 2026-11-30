// Matching Cardmarket public price files to TCGplayer cards.
// Cardmarket names don't distinguish variants, so versions sharing a name are paired by order:
// Cardmarket idProduct ascending <-> TCGplayer base → alt art → overnumbered → signature.
import { normalizeName, baseName, VARIANT_RANK } from "./tcg.mjs";

const key = (name) => normalizeName(baseName(name));
const MAX_ALTERNATIVES = 20;

// One-to-one: an expansion goes to the set it overlaps most, only when the overlap covers at least
// half of both the set's names and the expansion's names (promo expansions are reprints and fail this).
export function mapExpansions(cardsBySet, cmSingles) {
  const namesByExp = new Map();
  for (const p of cmSingles) {
    if (!namesByExp.has(p.idExpansion)) namesByExp.set(p.idExpansion, new Set());
    namesByExp.get(p.idExpansion).add(key(p.name));
  }
  const pairs = [];
  for (const [setId, cards] of cardsBySet) {
    const names = new Set(cards.map((c) => key(c.name)));
    for (const [exp, expNames] of namesByExp) {
      let n = 0;
      for (const k of names) if (expNames.has(k)) n++;
      if (n >= names.size * 0.5 && n >= expNames.size * 0.5 && n > 0) pairs.push([n, setId, exp]);
    }
  }
  const result = new Map(), usedExp = new Set();
  for (const [, setId, exp] of pairs.sort((a, b) => b[0] - a[0])) {
    if (result.has(setId) || usedExp.has(exp)) continue;
    result.set(setId, exp);
    usedExp.add(exp);
  }
  return result;
}

const val = (v) => (v ? v : null); // Cardmarket uses 0 for "no data"
const prices = (pg) => ({
  trend: val(pg?.trend), low: val(pg?.low), avg30: val(pg?.avg30),
  trendFoil: val(pg?.["trend-foil"]), lowFoil: val(pg?.["low-foil"]), avg30Foil: val(pg?.["avg30-foil"]),
});

// Foil-only cards (TCGplayer lists only Foil) are often listed on Cardmarket in either column,
// so either column agreeing with TCGplayer is enough.
function outOfRange(card, cm) {
  const tcg = card.tcg.normal?.market ?? card.tcg.foil?.market ?? null;
  const eur = (card.tcg.normal ? [cm.trend] : [cm.trendFoil, cm.trend]).filter((v) => v != null);
  if (tcg == null || !eur.length) return false;
  return !eur.some((v) => v < 1 || tcg < 1 || (v / tcg >= 0.2 && v / tcg <= 5));
}

// target: { exp } for a set mapped to its own expansion, { pool } for promo sets that draw on
// all unmapped expansions, undefined when nothing on Cardmarket matches.
export function attachCardmarket(cards, target, cmSingles, cmPriceById) {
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
  if (target?.pool) {
    // A brand-new set not yet on Cardmarket would otherwise grab promo reprints that share a name.
    let inPool = 0;
    for (const k of groups.keys()) if ((allByName.get(k) ?? []).some((p) => target.pool.has(p.idExpansion))) inPool++;
    if (inPool < groups.size * 0.5) target = undefined;
  }
  for (const [k, group] of groups) {
    const all = allByName.get(k) ?? [];
    const cmList = target?.exp != null ? all.filter((p) => p.idExpansion === target.exp)
                 : target?.pool ? all.filter((p) => target.pool.has(p.idExpansion)) : [];
    group.sort((a, b) => VARIANT_RANK[a.variant] - VARIANT_RANK[b.variant] || a.number.localeCompare(b.number));
    // Cardmarket adds later printings to the same expansion with higher ids, so extra CM products are fine;
    // fewer CM products means we can't tell which version is missing. In a promo pool only a 1↔1 name is safe.
    const ambiguous = target?.pool ? !(group.length === 1 && cmList.length === 1) : false;
    const tooFew = cmList.length < group.length;
    group.forEach((card, i) => {
      const p = ambiguous ? null : cmList[i];
      const cm = p ? { id: p.idProduct, ...prices(cmPriceById.get(p.idProduct)), status: "ok" }
                   : { id: null, ...prices(null), status: cmList.length && (ambiguous || tooFew) ? "check" : "none" };
      if (p && (tooFew || outOfRange(card, cm))) cm.status = "check";
      cm.alternatives = all.length > 1 || cm.status !== "ok"
        ? [...cmList, ...all.filter((a) => !cmList.includes(a))].slice(0, MAX_ALTERNATIVES).map((a) => {
            const pg = prices(cmPriceById.get(a.idProduct));
            return { id: a.idProduct, idExpansion: a.idExpansion, trend: pg.trend, trendFoil: pg.trendFoil };
          })
        : [];
      card.cm = cm;
    });
  }
}
