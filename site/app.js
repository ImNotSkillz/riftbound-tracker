// "?v=__V__" is replaced with the commit id at deploy, so phones never run stale cached files.
import { formatEur, formatUsd, effectiveCm, copyValue, filterCards, sortCards, setProgress, collectionRows, finishes, binderAvailable, matchScan } from "./lib.js?v=__V__";
import { SUPABASE_URL } from "./config.js?v=__V__";

// db.js is loaded only when Supabase is configured, so the catalog works without it.
// If esm.sh or Supabase is unreachable the catalog must still work, so failures fall back to no db.
let db = null;
if (SUPABASE_URL) try { db = await import("./db.js?v=__V__"); } catch (e) { console.error(e); }

const $view = document.getElementById("view");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const CM_SEARCH = (name) => `https://www.cardmarket.com/it/Riftbound/Products/Search?searchString=${encodeURIComponent(name)}`;
const VARIANT_LABEL = { base: "Base", alt: "Alt art", over: "Overnumbered", sig: "Signature" };
const PAGE = 150;

const state = {
  sets: [], cards: [], products: [], report: null, cardsById: new Map(), expName: new Map(),
  coll: new Map(), overrides: new Map(), binders: [], wishlist: new Map(), scan: {}, session: null, userReady: false,
  setId: localStorage.getItem("set") ?? null,
  f: { q: "", rarity: "", type: "", domain: "", variant: "", owned: "", sort: "number" }, shown: PAGE,
};

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), 4000);
}

async function load() {
  const get = (n) => fetch(`data/${n}.json?v=__V__`).then((r) => { if (!r.ok) throw new Error(n); return r.json(); });
  [state.sets, state.cards, state.products, state.report] = await Promise.all(["sets", "cards", "products", "report"].map(get));
  state.cardsById = new Map(state.cards.map((c) => [c.id, c]));
  const code = new Map(state.sets.map((s) => [s.code, s.name]));
  for (const [c, v] of Object.entries(state.report.bySet)) if (v.cmExpansion) state.expName.set(v.cmExpansion, code.get(c) ?? c);
  if (state.setId && state.setId !== "all") state.setId = +state.setId;
  document.getElementById("updated").textContent = "Prezzi del " + new Date(state.report.generatedAt).toLocaleDateString("it-IT");
  if (db) {
    try { state.session = await db.getSession(); } catch (e) { toast("Accesso non verificato: " + e.message); }
    if (state.session) await reloadUserData();
  }
}

async function reloadUserData() {
  // Until a load succeeds, editing is disabled: saving from an empty local copy would overwrite real quantities.
  try { Object.assign(state, await db.loadAll()); state.userReady = true; }
  catch (e) { state.userReady = false; toast("Errore nel caricare la collezione: " + e.message); }
}

const setLabel = () => state.setId === "all" ? "Tutte le espansioni" : state.sets.find((s) => s.id === state.setId)?.name ?? "Scegli espansione";
const qtyOf = (id) => state.coll.get(id) ?? { qty: 0, qty_foil: 0 };
const cmFlag = (cm) => cm.status === "check" ? `<span class="flag check">da verificare</span>`
  : cm.status === "none" ? `<span class="flag none">no CM</span>` : "";
const mainEur = (card) => { const cm = effectiveCm(card, state.overrides); return card.tcg.normal ? cm.trend ?? cm.trendFoil : cm.trendFoil ?? cm.trend; };
const options = (vals, cur, all) => `<option value="">${all}</option>` + vals.map((v) => `<option ${v === cur ? "selected" : ""} value="${esc(v)}">${esc(v)}</option>`).join("");

// ---------- views ----------
function viewSets() {
  const now = Date.now(), DAY = 864e5;
  const date = (d) => new Date(d).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
  const big = (img) => img?.replace("_400w", "_in_1000x1000");
  const tile = (s) => {
    const pub = new Date(s.publishedOn).getTime(), soon = pub > now || !s.cardCount;
    const tag = soon ? `<span class="tag soon">IN ARRIVO</span>` : now - pub < 60 * DAY ? `<span class="tag new">NUOVA</span>` : `<span class="tag">${esc(s.code)}</span>`;
    const p = setProgress(state.cards, s.id, state.coll);
    const inner = `<span class="set-banner">${s.img ? `<img class="${esc(s.imgKind)}" src="${esc(big(s.img))}" alt="" loading="lazy">` : ""}</span>${tag}
      <span class="set-body"><b>${esc(s.name)}</b><span class="code">${esc(s.code)}</span>
      <span class="set-foot"><span class="n">${soon && !s.cardCount ? "—" : s.cardCount}<small>carte</small></span><span class="d">${date(s.publishedOn)}</span></span>
      ${state.session && s.cardCount ? `<span class="bar" title="${p.owned} di ${p.total}"><i style="width:${p.pct}%"></i></span>` : ""}</span>`;
    return s.cardCount ? `<a class="set ${state.setId === s.id ? "on" : ""}" href="#/set/${s.id}">${inner}</a>` : `<div class="set">${inner}</div>`;
  };
  const list = state.sets.filter((s) => s.cardCount > 0), soonList = state.sets.filter((s) => !s.cardCount);
  return `<h1>Tutte le espansioni di Riftbound, <span class="hl">una per una.</span></h1>
    <p class="lead">Scegli un'espansione per vedere le sue carte con i prezzi di Cardmarket e TCGplayer, aggiornati ogni giorno.</p>
    <div class="stats"><div><b>${list.length}</b>espansioni</div><div><b>${state.cards.length.toLocaleString("it-IT")}</b>carte</div>
      <div><b>${state.report.ok.toLocaleString("it-IT")}</b>prezzi Cardmarket abbinati</div></div>
    <div class="sets">${list.map(tile).join("")}
      <a class="set ${state.setId === "all" ? "on" : ""}" href="#/set/all"><span class="set-banner"><span class="all">ALL</span></span>
        <span class="set-body"><b>Tutte le espansioni</b><span class="code">Ogni carta di Riftbound</span>
        <span class="set-foot"><span class="n">${state.cards.length}<small>carte</small></span></span></span></a></div>
    ${soonList.length ? `<h2>In arrivo</h2><div class="sets">${soonList.map(tile).join("")}</div>` : ""}`;
}

function viewCards() {
  if (state.setId == null) { location.hash = "#/sets"; return ""; }
  const f = state.f;
  const inSet = state.setId === "all" ? state.cards : state.cards.filter((c) => c.setId === state.setId);
  const uniq = (fn) => [...new Set(inSet.flatMap(fn))].filter(Boolean).sort();
  const list = sortCards(filterCards(state.cards, { ...f, setId: state.setId }, state.coll), f.sort);
  return `<div class="row" style="justify-content:space-between"><h1>${esc(setLabel())}</h1><a class="btn" href="#/scan">📷 Scansiona</a></div><input class="search" type="search" placeholder="Cerca per nome…" value="${esc(f.q)}" data-f="q" aria-label="Cerca carta">
    <details class="filters" ${f.rarity || f.type || f.domain || f.variant || f.owned ? "open" : ""}><summary>Filtri e ordinamento</summary>
    <div class="filter-grid">
      <select data-f="set" aria-label="Espansione"><option value="all">Tutte le espansioni</option>${state.sets.filter((s) => s.cardCount).map((s) => `<option value="${s.id}" ${s.id === state.setId ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select>
      <select data-f="rarity" aria-label="Rarità">${options(uniq((c) => c.rarity), f.rarity, "Tutte le rarità")}</select>
      <select data-f="type" aria-label="Tipo">${options(uniq((c) => c.type), f.type, "Tutti i tipi")}</select>
      <select data-f="domain" aria-label="Dominio">${options(uniq((c) => c.domain), f.domain, "Tutti i domini")}</select>
      <select data-f="variant" aria-label="Variante"><option value="">Tutte le versioni</option>${Object.entries(VARIANT_LABEL).map(([k, v]) => `<option value="${k}" ${f.variant === k ? "selected" : ""}>${v}</option>`).join("")}</select>
      <select data-f="owned" aria-label="Possesso"><option value="">Possedute e no</option><option value="yes" ${f.owned === "yes" ? "selected" : ""}>Solo possedute</option><option value="no" ${f.owned === "no" ? "selected" : ""}>Solo mancanti</option></select>
      <select data-f="sort" aria-label="Ordina"><option value="number">Ordina per numero</option><option value="name" ${f.sort === "name" ? "selected" : ""}>Ordina per nome</option><option value="price" ${f.sort === "price" ? "selected" : ""}>Ordina per prezzo</option></select>
    </div></details>
    <div class="count">${list.length} carte</div>
    <div class="grid">${list.slice(0, state.shown).map(tile).join("")}</div>
    ${list.length > state.shown ? `<p style="text-align:center"><button class="btn" data-more>Mostra altre</button></p>` : ""}`;
}

// Missing or broken pictures become a card-shaped box with the card's name.
const NOIMG = `const d=document.createElement('div');d.className='noimg';d.textContent=this.alt;this.replaceWith(d)`;
const cardImg = (c, lazy) => c.img
  ? `<img src="${esc(c.img)}" alt="${esc(c.name)}" ${lazy ? `loading="lazy"` : ""} onerror="${NOIMG}">`
  : `<div class="noimg">${esc(c.name)}</div>`;

function tile(c) {
  const q = qtyOf(c.id), n = q.qty + q.qty_foil;
  const cm = effectiveCm(c, state.overrides);
  return `<a class="tile ${n ? "" : db && state.session ? "missing" : ""}" href="#/card/${c.id}">
    ${cardImg(c, true)}
    ${n ? `<span class="own">×${n}</span>` : ""}
    <div class="name">${esc(c.name)}</div>
    <div class="price">${formatEur(mainEur(c))}${cmFlag(cm)}</div></a>`;
}

function viewCard(id) {
  const c = state.cardsById.get(+id);
  if (!c) return `<p class="empty">Carta non trovata.</p>`;
  const cm = effectiveCm(c, state.overrides), q = qtyOf(c.id);
  const set = state.sets.find((s) => s.id === c.setId);
  const tcgRow = (label, p) => p ? `<dt>${label} market</dt><dd>${formatUsd(p.market)}</dd><dt>${label} minimo</dt><dd>${formatUsd(p.low)}</dd>` : "";
  const counter = (field, label) => `<div class="counter-row"><span>${label}</span><div class="counter">
    <button data-qty="${field}" data-d="-1" aria-label="${label} meno uno">−</button><output>${q[field]}</output>
    <button data-qty="${field}" data-d="1" aria-label="${label} più uno">+</button></div></div>`;
  const siblings = sortCards(state.cards.filter((x) => x.setId === c.setId), "number");
  const at = siblings.findIndex((x) => x.id === c.id), prev = siblings[at - 1], next = siblings[at + 1];
  const info = [["Numero", `${set?.code ?? ""} ${c.number}`], ["Rarità", c.rarity], ["Tipo", c.type], ["Dominio", c.domain.join(", ")],
    ["Versione", VARIANT_LABEL[c.variant]], ["Espansione", set?.name], ["Uscita", set && new Date(set.publishedOn).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" })]]
    .filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("");
  return `<nav class="crumbs"><a href="#/sets">Espansioni</a><span>/</span><a href="#/set/${c.setId}">${esc(set?.name)}</a><span>/</span>${esc(c.name)}</nav>
    <div class="detail"><div class="pic">
    ${c.img ? `<button class="zoom-btn" data-zoom="${esc(c.img.replace("_400w", "_in_1000x1000"))}" aria-label="Ingrandisci ${esc(c.name)}">
      ${cardImg(c)}<span class="zoom-hint">✨ Tocca per ingrandire</span></button>
      ${c.imgFromOther ? `<p class="meta">Immagine di un'altra versione: TCGplayer non ha la foto di questa.</p>` : ""}` : cardImg(c)}
    </div><div>
      <h1>${esc(c.name)}<small>${esc(set?.code)} ${esc(c.number)}</small></h1>
      <p class="sub-lead">${esc(c.rarity)} · ${esc(c.type)}${cm.status !== "none" && mainEur(c) != null ? ` · <b style="color:var(--text)">${formatEur(mainEur(c))}</b> su Cardmarket` : ""}</p>
      <dl class="info">${info}</dl>
      ${c.text ? `<p class="text">${esc(c.text)}</p>` : ""}
      ${db ? (state.session ? (!state.userReady ? notReady() : `<div class="panel mine"><h3>Nella mia collezione</h3>${myCounters(c, q, counter)}
        <p class="meta">Valore: <b style="color:var(--text)">${formatEur(copyValue(c, q.qty, q.qty_foil, state.overrides))}</b></p>
        ${binderAdder(c, q)}
        <p style="margin:12px 0 0"><button class="btn ${state.wishlist.has(c.id) ? "primary" : ""}" data-wish>${state.wishlist.has(c.id) ? "♥ Nella wishlist" : "♡ Aggiungi alla wishlist"}</button></p></div>`)
        : `<div class="panel mine"><a class="btn primary" href="#/collection">Accedi</a> <span class="meta">per aggiungerla alla collezione</span></div>`) : ""}
      <div class="prices">
        <div class="panel pbox"><h3>Cardmarket ${cmFlag(cm)}</h3>
          ${cm.status === "none" ? `<p class="meta">Non disponibile su Cardmarket.</p>` : `<p class="big-price">${formatEur(mainEur(c))}</p><dl>
            <dt>Trend</dt><dd>${formatEur(cm.trend)}</dd><dt>Minimo</dt><dd>${formatEur(cm.low)}</dd>
            <dt>Media 30 gg</dt><dd>${formatEur(cm.avg30)}</dd><dt>Trend foil</dt><dd>${formatEur(cm.trendFoil)}</dd>
            <dt>Minimo foil</dt><dd>${formatEur(cm.lowFoil)}</dd></dl>`}
          ${cm.overridden ? `<p class="warn" style="color:var(--ok)">Versione scelta da te.</p>` : ""}
          ${cm.status === "check" ? `<p class="warn">${cm.id ? "Non siamo sicuri che sia la versione giusta: controlla qui sotto." : "Ci sono più versioni con questo nome: scegli quella giusta qui sotto."}</p>` : ""}
          <a class="btn primary" href="${CM_SEARCH(c.baseName)}" target="_blank" rel="noopener">Compra su Cardmarket ↗</a></div>
        <div class="panel pbox"><h3>TCGplayer (USA)</h3>
          ${c.tcg.normal || c.tcg.foil ? `<p class="big-price">${formatUsd(c.tcg.normal?.market ?? c.tcg.foil?.market)}</p><dl>${tcgRow("Normale", c.tcg.normal)}${tcgRow("Foil", c.tcg.foil)}</dl>` : `<p class="meta">Nessun prezzo.</p>`}
          <a class="btn light" href="${esc(c.tcgUrl)}" target="_blank" rel="noopener">Compra su TCGplayer ↗</a></div>
      </div>
      ${c.cm.alternatives.length ? `<h2>Versione Cardmarket sbagliata?</h2>
        <p class="meta">Prodotti Cardmarket con lo stesso nome: confronta i prezzi con quelli che vedi su Cardmarket e scegli quello giusto${db && state.session && state.userReady ? "" : " (serve l'accesso)"}.</p>
        <div class="alts">${c.cm.alternatives.map((a) => `<div class="alt ${a.id === cm.id ? "on" : ""}">
          <span>${esc(state.expName.get(a.idExpansion) ?? "Promo/altro")} <small class="meta">#${a.id}</small><br>
          <small>${formatEur(a.trend)} · foil ${formatEur(a.trendFoil)}</small></span>
          ${db && state.session && state.userReady ? (a.id === cm.id ? `<small>in uso</small>` : `<button class="btn" data-override="${a.id}">Usa questa</button>`) : ""}</div>`).join("")}
          ${state.overrides.has(c.id) ? `<button class="btn" data-override="">Torna alla scelta automatica</button>` : ""}</div>` : ""}
    </div></div>
    <nav class="pager">${prev ? `<a href="#/card/${prev.id}"><small>Carta precedente</small><b>${esc(prev.name)}</b></a>` : ""}
      ${next ? `<a class="next" href="#/card/${next.id}"><small>Carta successiva</small><b>${esc(next.name)}</b></a>` : ""}</nav>`;
}

// Only the printings that exist: a foil-only card gets a single "Copie" counter (stored as foil), and vice versa.
// A count already saved on the other field stays visible so it can still be corrected.
function myCounters(c, q, counter) {
  const fin = finishes(c);
  if (fin.length > 1) return counter("qty", "Normale") + counter("qty_foil", "Foil");
  const other = fin[0] === "qty" ? "qty_foil" : "qty";
  return counter(fin[0], fin[0] === "qty_foil" ? "Copie (esiste solo foil)" : "Copie")
    + (q[other] ? counter(other, other === "qty_foil" ? "Foil" : "Normale") : "");
}

// Binders hold only copies you own: the finish choice lists owned finishes with how many are still free.
function binderAdder(c, q) {
  if (!q.qty && !q.qty_foil) return `<p class="meta">Aggiungila alla collezione per poterla mettere in un raccoglitore.</p>`;
  if (!state.binders.length) return `<p class="meta"><a href="#/binders">Crea un raccoglitore</a> per sistemarci questa carta.</p>`;
  const owned = [[false, q.qty, "normale"], [true, q.qty_foil, "foil"]].filter(([, n]) => n > 0)
    .map(([foil, , label]) => ({ foil, label, free: binderAvailable(c.id, foil, state.coll, state.binders) }));
  const free = owned.reduce((s, o) => s + o.free, 0);
  if (!free) return `<p class="meta">Tutte le copie che possiedi sono già in un raccoglitore.</p>`;
  return `<div class="row"><select class="search" style="width:auto" id="binderSel" aria-label="Raccoglitore">${state.binders.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join("")}</select>
    ${owned.length > 1 ? `<select class="search" style="width:auto" id="binderFoil" aria-label="Versione">${owned.map((o) => `<option value="${o.foil}" ${o.free ? "" : "disabled"}>${o.label} (${o.free} libere)</option>`).join("")}</select>`
      : `<input type="hidden" id="binderFoil" value="${owned[0].foil}"><span class="meta">${owned[0].free} ${owned[0].free === 1 ? "copia libera" : "copie libere"}</span>`}
    <button class="btn" data-addbinder>Aggiungi al raccoglitore</button></div>`;
}

function viewWishlist() {
  if (!db || !state.session) return viewLogin();
  if (!state.userReady) return notReady();
  const items = [...state.wishlist].sort((a, b) => String(b[1]).localeCompare(String(a[1])))
    .map(([id]) => ({ id, c: state.cardsById.get(id), have: qtyOf(id).qty + qtyOf(id).qty_foil > 0 }));
  const missing = items.filter((x) => x.c && !x.have);
  const cost = missing.reduce((s, x) => s + (mainEur(x.c) ?? 0), 0);
  return `<h1>Wishlist</h1><p class="lead">Le carte che vuoi. Aggiungile dalla loro scheda con ♡.</p>
    <div class="stat"><div><b>${items.length}</b><small>carte desiderate</small></div><div><b>${missing.length}</b><small>ancora da prendere</small></div>
      <div><b>${formatEur(cost)}</b><small>costo stimato (trend Cardmarket)</small></div></div>
    <div class="binder-grid">${items.map(({ id, c, have }) => `<div class="bcard"><a class="tile ${have ? "" : "missing-not"}" href="#/card/${id}">${c ? cardImg(c, true) : `<div class="noimg">Carta non trovata (#${id})</div>`}
        ${have ? `<span class="own">✓ Ce l'hai</span>` : ""}</a>
      <div class="bmeta"><b>${esc(c?.name ?? "")}</b><span>${c ? formatEur(mainEur(c)) : "—"}</span></div>
      <div class="row">${c ? `<a class="btn small primary" href="${CM_SEARCH(c.baseName)}" target="_blank" rel="noopener">Compra ↗</a>` : ""}
        <button class="btn small" data-unwish="${id}">Rimuovi</button></div></div>`).join("")
      || `<p class="empty">La wishlist è vuota. Apri una carta e premi "♡ Aggiungi alla wishlist".</p>`}</div>`;
}

function viewProducts() {
  if (state.setId == null) { location.hash = "#/sets"; return ""; }
  const inSet = (p) => state.setId === "all" || p.setId === state.setId;
  // "Da" = cheapest offer now (what the shop page shows first); trend/market = recent sales average.
  const row = (p, fmt) => `<a class="item" href="${esc(p.url)}" target="_blank" rel="noopener">
    ${p.img ? `<img src="${esc(p.img)}" alt="" loading="lazy">` : `<span></span>`}
    <div>${esc(p.name)}<div class="sub">${p.source === "cm" ? `Cardmarket · trend ${formatEur(p.price)}` : `TCGplayer · market ${formatUsd(p.price)}`}</div></div>
    <div class="val"><small class="meta">da</small> ${fmt(p.low ?? p.price)}</div></a>`;
  const tcg = state.products.filter((p) => p.source === "tcg" && inSet(p));
  const cm = state.products.filter((p) => p.source === "cm" && inSet(p));
  return `<h1>Prodotti · ${esc(setLabel())}</h1>
    <p class="lead">"Da" è l'offerta più economica del giorno; il trend è la media delle vendite recenti. Prezzi Cardmarket in euro, TCGplayer in dollari (non convertiti).</p>
    <h2>Cardmarket (€)</h2><div class="list">${cm.map((p) => row(p, formatEur)).join("") || `<p class="empty">Nessun prodotto.</p>`}</div>
    <h2>TCGplayer ($)</h2><div class="list">${tcg.map((p) => row(p, formatUsd)).join("") || `<p class="empty">Nessun prodotto.</p>`}</div>`;
}

function viewLogin() {
  if (!db) return `<p class="empty">La collezione non è ancora collegata: segui <b>docs/SETUP.md</b> per configurare Supabase.</p>`;
  return `<form class="login" id="login"><h1>Accedi</h1>
    <input type="email" name="email" placeholder="Email" autocomplete="email" required aria-label="Email">
    <input type="password" name="password" placeholder="Password" autocomplete="current-password" required aria-label="Password">
    <button class="btn primary">Entra</button></form>`;
}

const notReady = () => `<p class="empty">La collezione non è stata caricata, quindi le modifiche sono bloccate per non sovrascrivere i dati.<br><br><button class="btn primary" data-retry>Riprova</button></p>`;

function viewCollection() {
  if (!db || !state.session) return viewLogin();
  if (!state.userReady) return notReady();
  const rows = collectionRows(state.coll, state.cardsById)
    .filter((r) => !r.card || state.setId == null || state.setId === "all" || r.card.setId === state.setId);
  const val = (r) => (r.card ? copyValue(r.card, r.qty, r.qty_foil, state.overrides) : 0);
  rows.sort((a, b) => val(b) - val(a));
  const total = rows.reduce((s, r) => s + val(r), 0);
  const p = setProgress(state.cards, state.setId ?? "all", state.coll);
  return `<h1>La mia collezione · ${esc(setLabel())}</h1>
    <div class="stat"><div><b>${formatEur(total)}</b><small>valore (trend Cardmarket)</small></div>
      <div><b>${p.pct}%</b><small>${p.owned} di ${p.total} carte</small></div>
      <div><b>${rows.reduce((s, r) => s + r.qty + r.qty_foil, 0)}</b><small>copie</small></div></div>
    <div class="list">${rows.map((r) => r.card ? `<a class="item" href="#/card/${r.cardId}">
        ${r.card.img ? `<img src="${esc(r.card.img)}" alt="" loading="lazy">` : "<span></span>"}<div>${esc(r.card.name)}<div class="sub">${r.qty} normali · ${r.qty_foil} foil</div></div>
        <div class="val">${formatEur(val(r))}</div></a>`
      : `<div class="item"><span></span><div>Carta non trovata (#${r.cardId})<div class="sub">${r.qty} normali · ${r.qty_foil} foil · non più nel catalogo</div></div><div class="val">—</div></div>`).join("")
      || `<p class="empty">Nessuna carta. Apri una carta e premi + per aggiungerla.</p>`}</div>
    <p class="meta" style="margin-top:18px">Backup ed esci: nella pagina <a href="#/profile">Profilo</a>.</p>`;
}

function viewProfile() {
  if (!db || !state.session) return viewLogin();
  if (!state.userReady) return notReady();
  const rows = collectionRows(state.coll, state.cardsById);
  const total = rows.reduce((s, r) => s + (r.card ? copyValue(r.card, r.qty, r.qty_foil, state.overrides) : 0), 0);
  const p = setProgress(state.cards, "all", state.coll);
  return `<h1>Profilo</h1><p class="lead">${esc(state.session.user?.email)}</p>
    <div class="stat"><div><b>${formatEur(total)}</b><small>valore collezione</small></div>
      <div><b>${p.owned}</b><small>carte diverse su ${p.total}</small></div>
      <div><b>${rows.reduce((s, r) => s + r.qty + r.qty_foil, 0)}</b><small>copie totali</small></div>
      <div><b>${state.binders.length}</b><small>raccoglitori</small></div><div><b>${state.wishlist.size}</b><small>in wishlist</small></div></div>
    <h2>Backup</h2><p class="meta">Scarica ogni tanto una copia della collezione e dei raccoglitori. "Importa" sostituisce tutto con il file scelto.</p>
    <div class="row"><button class="btn" data-export>Esporta</button>
      <label class="btn">Importa<input type="file" accept="application/json" data-import hidden></label></div>
    <h2>Account</h2><button class="btn danger" data-logout>Esci</button>`;
}

function binderValue(b) {
  return b.cards.reduce((s, x) => { const c = state.cardsById.get(x.card_id); return s + (c ? copyValue(c, x.foil ? 0 : x.qty, x.foil ? x.qty : 0, state.overrides) : 0); }, 0);
}

function viewBinders() {
  if (!db || !state.session) return viewLogin();
  if (!state.userReady) return notReady();
  return `<h1>Raccoglitori</h1>
    <form class="row" id="newBinder"><input class="search" style="flex:1" name="name" placeholder="Nome nuovo raccoglitore" required aria-label="Nome raccoglitore"><button class="btn primary">Crea</button></form>
    <div class="list" style="margin-top:12px">${state.binders.map((b) => `<a class="item" href="#/binder/${b.id}"><span></span>
      <div>${esc(b.name)}<div class="sub">${b.cards.reduce((s, x) => s + x.qty, 0)} carte</div></div><div class="val">${formatEur(binderValue(b))}</div></a>`).join("")
      || `<p class="empty">Nessun raccoglitore. Creane uno, poi aggiungi carte dalla loro scheda.</p>`}</div>`;
}

function viewBinder(id) {
  if (!db || !state.session) return viewLogin();
  if (!state.userReady) return notReady();
  const b = state.binders.find((x) => x.id === id);
  if (!b) return `<p class="empty">Raccoglitore non trovato.</p>`;
  const qty = b.cards.reduce((s, x) => s + x.qty, 0);
  return `<nav class="crumbs"><a href="#/binders">Raccoglitori</a><span>/</span>${esc(b.name)}</nav>
    <h1>${esc(b.name)}</h1><div class="stat"><div><b>${formatEur(binderValue(b))}</b><small>valore</small></div><div><b>${qty}</b><small>carte</small></div></div>
    <div class="binder-grid">${b.cards.map((x) => { const c = state.cardsById.get(x.card_id);
      const val = c ? copyValue(c, x.foil ? 0 : x.qty, x.foil ? x.qty : 0, state.overrides) : 0;
      return `<div class="bcard"><a class="tile" href="#/card/${x.card_id}">${c ? cardImg(c, true) : `<div class="noimg">Carta non trovata (#${x.card_id})</div>`}
          ${x.qty > 1 ? `<span class="own">×${x.qty}</span>` : ""}${x.foil ? `<span class="foil-tag">FOIL</span>` : ""}</a>
        <div class="bmeta"><b>${esc(c?.name ?? "")}</b><span>${formatEur(val)}</span></div>
        <div class="counter"><button data-bq="${x.card_id}" data-foil="${x.foil}" data-d="-1" aria-label="meno uno">−</button><output>${x.qty}</output>
        <button data-bq="${x.card_id}" data-foil="${x.foil}" data-d="1" aria-label="più uno">+</button></div></div>`; }).join("")
      || `<p class="empty">Vuoto. Aggiungi carte dalla loro scheda.</p>`}</div>
    <h2>Gestisci</h2><div class="row"><button class="btn" data-rename="${b.id}">Rinomina</button><button class="btn danger" data-delbinder="${b.id}">Elimina</button></div>`;
}

// ---------- router ----------
function render() {
  const [, route = "sets", arg] = location.hash.split("/");
  if (route === "set") { // #/set/<id> selects the expansion, then shows its cards
    state.setId = arg === "all" ? "all" : +arg; localStorage.setItem("set", state.setId); state.shown = PAGE;
    location.replace("#/cards"); return;
  }
  document.getElementById("account").innerHTML = !db ? "" : state.session
    ? `<a href="#/profile" class="acct" aria-label="Profilo">👤</a>` : `<a href="#/profile" class="btn small primary">Accedi</a>`;
  document.getElementById("menu").open = false;
  for (const a of document.querySelectorAll(".tabs a, .top-nav a")) a.classList.toggle("on", a.dataset.tab === route || (route === "card" && a.dataset.tab === "cards") || (route === "binder" && a.dataset.tab === "binders"));
  const views = { sets: viewSets, cards: viewCards, card: viewCard, products: viewProducts, collection: viewCollection, binders: viewBinders, binder: viewBinder, profile: viewProfile, wishlist: viewWishlist, scan: viewScan };
  $view.innerHTML = (views[route] ?? viewSets)(arg);
  if (route === "scan") scanMount(); else scanStop();
}

// ---------- actions ----------
async function changeQty(cardId, field, d) {
  const prev = qtyOf(cardId), next = { ...prev, [field]: Math.max(0, prev[field] + d) };
  state.coll.set(cardId, next); render(); // optimistic
  try { await db.setQty(cardId, next.qty, next.qty_foil); if (!next.qty && !next.qty_foil) state.coll.delete(cardId); }
  catch (e) { state.coll.set(cardId, prev); render(); toast("Non salvato: " + e.message); }
}

async function run(fn) {
  try { await fn(); await reloadUserData(); render(); } catch (e) { toast("Errore: " + e.message); }
}

document.addEventListener("click", async (ev) => {
  const t = ev.target.closest("[data-scan],[data-rescan],[data-scanadd],[data-wish],[data-unwish],[data-zoom],[data-retry],[data-more],[data-qty],[data-override],[data-addbinder],[data-bq],[data-rename],[data-delbinder],[data-export],[data-logout]");
  if (!t) return;
  const cardId = +location.hash.split("/")[2];
  if (t.dataset.scan != null) { scanCapture(); return; }
  if (t.dataset.rescan != null) { state.scan = {}; render(); return; }
  if (t.dataset.scanadd) {
    const c = state.cardsById.get(+t.dataset.scanadd);
    state.scan = {}; changeQty(c.id, t.dataset.field, 1); toast("Aggiunta: " + c.name);
    return;
  }
  if (t.dataset.zoom) {
    const d = document.getElementById("zoom"), img = d.querySelector("img");
    img.src = t.dataset.zoom; img.alt = t.getAttribute("aria-label"); d.showModal(); holoIdle();
  } else if (t.dataset.retry != null) { await reloadUserData(); render(); }
  else if (t.dataset.more != null) { state.shown += PAGE; render(); }
  else if (t.dataset.qty) changeQty(cardId, t.dataset.qty, +t.dataset.d);
  else if (t.dataset.override != null) run(() => db.setOverride(cardId, t.dataset.override ? +t.dataset.override : null));
  else if (t.dataset.addbinder != null) {
    const bid = document.getElementById("binderSel").value, foil = document.getElementById("binderFoil").value === "true";
    if (!binderAvailable(cardId, foil, state.coll, state.binders)) return toast("Non hai altre copie libere di questa versione");
    const cur = state.binders.find((b) => b.id === bid)?.cards.find((x) => x.card_id === cardId && x.foil === foil)?.qty ?? 0;
    run(() => db.setBinderCard(bid, cardId, foil, cur + 1)).then(() => toast("Aggiunta al raccoglitore"));
  } else if (t.dataset.bq) {
    const bid = location.hash.split("/")[2], foil = t.dataset.foil === "true", id = +t.dataset.bq, d = +t.dataset.d;
    if (d > 0 && !binderAvailable(id, foil, state.coll, state.binders)) return toast("Non hai altre copie libere: aggiungile prima alla collezione");
    const cur = state.binders.find((b) => b.id === bid).cards.find((x) => x.card_id === id && x.foil === foil).qty;
    run(() => db.setBinderCard(bid, id, foil, Math.max(0, cur + d)));
  } else if (t.dataset.wish != null) run(() => db.setWish(cardId, !state.wishlist.has(cardId)));
  else if (t.dataset.unwish) run(() => db.setWish(+t.dataset.unwish, false));
  else if (t.dataset.rename) { const n = prompt("Nuovo nome"); if (n?.trim()) run(() => db.renameBinder(t.dataset.rename, n.trim())); }
  else if (t.dataset.delbinder) { if (confirm("Eliminare il raccoglitore? Le carte nella collezione non vengono toccate.")) run(() => db.deleteBinder(t.dataset.delbinder)).then(() => (location.hash = "#/binders")); }
  else if (t.dataset.export != null) {
    try {
      const blob = new Blob([JSON.stringify(await db.exportAll(), null, 1)], { type: "application/json" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `riftbound-backup-${new Date().toISOString().slice(0, 10)}.json` });
      a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { toast("Errore: " + e.message); }
  } else if (t.dataset.logout != null) { await db.signOut(); state.session = null; state.userReady = false; state.coll = new Map(); state.overrides = new Map(); state.binders = []; state.wishlist = new Map(); render(); }
});

document.addEventListener("input", (ev) => {
  const f = ev.target.dataset.f;
  if (!f) return;
  if (f === "set") { // the expansion filter is the same choice as the MENU
    state.setId = ev.target.value === "all" ? "all" : +ev.target.value;
    localStorage.setItem("set", state.setId); state.shown = PAGE; render(); return;
  }
  state.f[f] = ev.target.value; state.shown = PAGE;
  if (f === "q") { // re-render keeping focus in the search box
    const pos = ev.target.selectionStart; render();
    const s = document.querySelector('[data-f="q"]'); s.focus(); s.setSelectionRange(pos, pos);
  } else render();
});

document.addEventListener("change", async (ev) => {
  if (ev.target.dataset.import == null) return;
  const file = ev.target.files[0];
  if (!file || !confirm("L'importazione SOSTITUISCE collezione, raccoglitori e correzioni attuali. Continuare?")) return;
  try { await db.importAll(JSON.parse(await file.text())); await reloadUserData(); render(); toast("Importazione completata"); }
  catch (e) { toast("Importazione fallita: " + e.message); }
});

document.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const fd = new FormData(ev.target);
  if (ev.target.id === "login") {
    try { state.session = await db.signIn(fd.get("email"), fd.get("password")); await reloadUserData(); render(); }
    catch (e) { toast("Accesso non riuscito: " + e.message); }
  } else if (ev.target.id === "scanManual") {
    state.scan = { results: matchScan(`${fd.get("set")} • ${fd.get("num").trim()}/999`, state.cards, state.sets), text: "" }; render();
  } else if (ev.target.id === "newBinder") run(() => db.createBinder(fd.get("name").trim()));
});

// Close the MENU when tapping anywhere else.
document.addEventListener("click", (e) => { const m = document.getElementById("menu"); if (m.open && !m.contains(e.target)) m.open = false; });
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
load().then(() => { if (!location.hash) location.hash = "#/sets"; render(); })
  .catch((e) => { $view.innerHTML = `<p class="empty">Impossibile caricare i dati (${esc(e.message)}).</p>`; });

// ---------- enlarged card with holo effect ----------
// The card tilts and its rainbow sheen follows the finger/mouse; with no input it sways by itself.
const zoom = document.getElementById("zoom"), holo = zoom.querySelector(".holo");
let touching = false, raf = 0;
function holoSet(x, y) { // x, y in 0..1 across the card
  holo.style.setProperty("--mx", `${x * 100}%`);
  holo.style.setProperty("--my", `${y * 100}%`);
  holo.style.setProperty("--ry", `${(x - 0.5) * 14}deg`);
  holo.style.setProperty("--rx", `${(0.5 - y) * 14}deg`);
}
function holoIdle() {
  cancelAnimationFrame(raf);
  const step = (t) => {
    if (!zoom.open) return;
    if (!touching) holoSet(0.5 + 0.35 * Math.sin(t / 1300), 0.5 + 0.3 * Math.cos(t / 1700));
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}
holo.addEventListener("pointermove", (e) => {
  touching = true;
  const r = holo.getBoundingClientRect();
  holoSet(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
});
holo.addEventListener("pointerleave", () => (touching = false));
holo.addEventListener("pointerup", () => (touching = false));
// Tap outside the card closes it (Esc also works natively).
zoom.addEventListener("click", (e) => { if (!holo.contains(e.target)) zoom.close(); });
zoom.addEventListener("close", () => cancelAnimationFrame(raf));

// ---------- card scanner (OCR in the browser with Tesseract.js) ----------
// shortcut: OCR of name + printed code, accuracy depends on light/camera; upgrade to image matching if too unreliable.
let scanStream = null, ocrWorker = null;
async function loadOcr() {
  if (ocrWorker) return ocrWorker;
  if (!window.Tesseract) await new Promise((ok, ko) => document.head.appendChild(Object.assign(document.createElement("script"),
    { src: "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js", onload: ok, onerror: () => ko(new Error("OCR non scaricato")) })));
  return (ocrWorker = await window.Tesseract.createWorker("eng"));
}
async function scanMount() {
  const v = document.getElementById("scanVideo");
  if (!v) return;
  try {
    scanStream ??= await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1920 } }, audio: false });
    v.srcObject = scanStream;
  } catch (e) { document.getElementById("scanStatus").textContent = "Fotocamera non disponibile: " + e.message; }
  loadOcr().catch(() => {}); // start the ~5 MB download while the user frames the card
}
function scanStop() { scanStream?.getTracks().forEach((t) => t.stop()); scanStream = null; }

function crop(v, frame, x, y, w, h, scale) { // x,y,w,h as fractions of the framed card
  const vr = v.getBoundingClientRect(), fr = frame.getBoundingClientRect(), s = v.videoWidth / vr.width;
  const fx = (fr.left - vr.left) * s, fy = (fr.top - vr.top) * s, fw = fr.width * s, fh = fr.height * s;
  const c = document.createElement("canvas");
  c.width = Math.round(fw * w * scale); c.height = Math.round(fh * h * scale);
  const g = c.getContext("2d");
  g.filter = "grayscale(1) contrast(1.6)";
  g.drawImage(v, fx + fw * x, fy + fh * y, fw * w, fh * h, 0, 0, c.width, c.height);
  return c;
}

async function scanCapture() {
  const v = document.getElementById("scanVideo"), frame = document.querySelector(".scan-frame");
  if (!v?.videoWidth) return toast("Fotocamera non pronta");
  state.scan = { busy: true }; document.getElementById("scanStatus").textContent = "Lettura in corso…";
  document.querySelector("[data-scan]").disabled = true;
  try {
    const w = await loadOcr();
    const whole = crop(v, frame, 0, 0, 1, 1, 1000 / (frame.getBoundingClientRect().width * v.videoWidth / v.getBoundingClientRect().width));
    const code = crop(v, frame, 0, 0.9, 0.65, 0.1, 3); // bottom-left strip with "OGN • 301*/298"
    const text = (await w.recognize(code)).data.text + "\n" + (await w.recognize(whole)).data.text;
    state.scan = { results: matchScan(text, state.cards, state.sets), text };
  } catch (e) { state.scan = {}; toast("Scansione non riuscita: " + e.message); }
  render();
}

function viewScan() {
  const s = state.scan ?? {};
  const manual = `<form class="row" id="scanManual" style="margin-top:14px"><select class="search" style="width:auto" name="set" aria-label="Espansione">
      ${state.sets.filter((x) => x.cardCount).map((x) => `<option value="${esc(x.code)}" ${x.id === state.setId ? "selected" : ""}>${esc(x.code)}</option>`).join("")}</select>
    <input class="search" style="flex:1;min-width:120px" name="num" placeholder="Numero, es. 301*" required aria-label="Numero carta"><button class="btn">Cerca</button></form>`;
  if (s.results) {
    const add = (c) => !state.session ? `<a class="btn small primary" href="#/profile">Accedi per aggiungere</a>`
      : finishes(c).map((f) => `<button class="btn small ${f === "qty" ? "primary" : ""}" data-scanadd="${c.id}" data-field="${f}">+1 ${finishes(c).length > 1 ? (f === "qty" ? "Normale" : "Foil") : ""}</button>`).join("");
    return `<h1>Risultato</h1>
      ${s.results.length ? `<div class="binder-grid">${s.results.map((c) => `<div class="bcard"><a class="tile" href="#/card/${c.id}">${cardImg(c, true)}</a>
        <div class="bmeta"><b>${esc(c.name)}</b><span>${esc(state.sets.find((x) => x.id === c.setId)?.code)} ${esc(c.number)}</span></div>
        <div class="row">${add(c)}</div></div>`).join("")}</div>`
        : `<p class="empty">Nessuna carta riconosciuta. Riprova con più luce, oppure cerca il numero qui sotto.</p>`}
      <p style="margin-top:18px"><button class="btn primary" data-rescan>📷 Scansiona un'altra</button></p>${manual}
      <details style="margin-top:14px"><summary class="meta">Testo letto (per capire cosa non va)</summary><pre class="text">${esc(s.text ?? "")}</pre></details>`;
  }
  return `<h1>Scanner</h1><p class="lead">Metti la carta dentro la cornice, ben illuminata e dritta, poi premi Scansiona.</p>
    <div class="scan-cam"><video id="scanVideo" playsinline muted autoplay></video><div class="scan-frame"></div></div>
    <p style="text-align:center;margin:14px 0 4px"><button class="btn primary" data-scan ${s.busy ? "disabled" : ""}>📷 Scansiona</button></p>
    <p class="meta" id="scanStatus" style="text-align:center">${s.busy ? "Lettura in corso…" : "La prima volta scarica il lettore (circa 5 MB)."}</p>${manual}`;
}
