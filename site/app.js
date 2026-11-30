// "?v=__V__" is replaced with the commit id at deploy, so phones never run stale cached files.
import { formatEur, formatUsd, effectiveCm, copyValue, filterCards, sortCards, setProgress, collectionRows } from "./lib.js?v=__V__";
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
  coll: new Map(), overrides: new Map(), binders: [], session: null, userReady: false,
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
  const item = (id, name, sub, img) => {
    const p = setProgress(state.cards, id, state.coll);
    return `<a class="set ${state.setId === id ? "on" : ""}" href="#/set/${id}">
      <span class="set-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}</span>
      <span class="set-body"><b>${esc(name)}</b><small>${esc(sub)}</small>
      <small>${p.owned} / ${p.total} carte · ${p.pct}%</small>
      <span class="bar"><i style="width:${p.pct}%"></i></span></span></a>`;
  };
  const list = state.sets.filter((s) => s.cardCount > 0);
  const soon = state.sets.filter((s) => s.cardCount === 0);
  return `<h1>Quale espansione vuoi vedere?</h1><div class="sets">
    ${list.map((s) => item(s.id, s.name, `${s.code} · ${new Date(s.publishedOn).toLocaleDateString("it-IT")}`, s.img)).join("")}
    ${item("all", "Tutte le espansioni", "Tutte le carte di tutte le espansioni")}</div>
    ${soon.length ? `<h2>In arrivo</h2><div class="list">${soon.map((s) => `<div class="item"><span></span><div>${esc(s.name)}<div class="sub">uscita ${new Date(s.publishedOn).toLocaleDateString("it-IT")} · carte non ancora pubblicate</div></div></div>`).join("")}</div>` : ""}`;
}

function viewCards() {
  if (state.setId == null) { location.hash = "#/sets"; return ""; }
  const f = state.f;
  const inSet = state.setId === "all" ? state.cards : state.cards.filter((c) => c.setId === state.setId);
  const uniq = (fn) => [...new Set(inSet.flatMap(fn))].filter(Boolean).sort();
  const list = sortCards(filterCards(state.cards, { ...f, setId: state.setId }, state.coll), f.sort);
  return `<input class="search" type="search" placeholder="Cerca per nome…" value="${esc(f.q)}" data-f="q" aria-label="Cerca carta">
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
  const counter = (field, label) => `<div class="row"><span style="width:70px">${label}</span><div class="counter">
    <button data-qty="${field}" data-d="-1" aria-label="${label} meno uno">−</button><output>${q[field]}</output>
    <button data-qty="${field}" data-d="1" aria-label="${label} più uno">+</button></div></div>`;
  return `<div class="detail">
    ${c.img ? `<button class="zoom-btn" data-zoom="${esc(c.img.replace("_400w", "_in_1000x1000"))}" aria-label="Ingrandisci ${esc(c.name)}">
      ${cardImg(c)}<span class="zoom-hint">🔍 Tocca per ingrandire</span></button>
      ${c.imgFromOther ? `<p class="meta" style="text-align:center">Immagine di un'altra versione: TCGplayer non ha la foto di questa.</p>` : ""}` : cardImg(c)}
    <div>
      <h1>${esc(c.name)}</h1>
      <div class="meta">${esc(set?.name)} · #${esc(c.number)} · ${esc(c.rarity)} · ${esc(c.type)} · ${esc(c.domain.join(", "))} · ${VARIANT_LABEL[c.variant]}</div>
      ${c.text ? `<p class="text">${esc(c.text)}</p>` : ""}
      ${db ? (state.session ? (!state.userReady ? notReady() : `<h2>Nella mia collezione</h2>${counter("qty", "Normale")}${counter("qty_foil", "Foil")}
        <p class="meta">Valore: ${formatEur(copyValue(c, q.qty, q.qty_foil, state.overrides))}</p>
        ${state.binders.length ? `<div class="row"><select id="binderSel" aria-label="Raccoglitore">${state.binders.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join("")}</select>
          <label><input type="checkbox" id="binderFoil"> foil</label><button class="btn" data-addbinder>Aggiungi al raccoglitore</button></div>` : ""}`)
        : `<p class="meta"><a href="#/collection">Accedi</a> per aggiungerla alla collezione.</p>`) : ""}
      <h2>Prezzi</h2><div class="prices">
        <div class="pbox"><h3>Cardmarket ${cmFlag(cm)}</h3>
          ${cm.status === "none" ? `<p class="meta">Non disponibile su Cardmarket.</p>` : `<dl>
            <dt>Trend</dt><dd>${formatEur(cm.trend)}</dd><dt>Minimo</dt><dd>${formatEur(cm.low)}</dd>
            <dt>Media 30 gg</dt><dd>${formatEur(cm.avg30)}</dd><dt>Trend foil</dt><dd>${formatEur(cm.trendFoil)}</dd>
            <dt>Minimo foil</dt><dd>${formatEur(cm.lowFoil)}</dd></dl>`}
          ${cm.overridden ? `<p class="warn" style="color:var(--ok)">Versione scelta da te.</p>` : ""}
          ${cm.status === "check" ? `<p class="warn">${cm.id ? "Non siamo sicuri che sia la versione giusta: controlla qui sotto." : "Ci sono più versioni con questo nome: scegli quella giusta qui sotto."}</p>` : ""}
          <p><a class="btn primary" href="${CM_SEARCH(c.baseName)}" target="_blank" rel="noopener">Compra su Cardmarket</a></p></div>
        <div class="pbox"><h3>TCGplayer (USA)</h3>
          ${c.tcg.normal || c.tcg.foil ? `<dl>${tcgRow("Normale", c.tcg.normal)}${tcgRow("Foil", c.tcg.foil)}</dl>` : `<p class="meta">Nessun prezzo.</p>`}
          <p><a class="btn" href="${esc(c.tcgUrl)}" target="_blank" rel="noopener">Compra su TCGplayer</a></p></div>
      </div>
      ${c.cm.alternatives.length ? `<h2>Versione Cardmarket sbagliata?</h2>
        <p class="meta">Prodotti Cardmarket con lo stesso nome: confronta i prezzi con quelli che vedi su Cardmarket e scegli quello giusto${db && state.session && state.userReady ? "" : " (serve l'accesso)"}.</p>
        <div class="alts">${c.cm.alternatives.map((a) => `<div class="alt ${a.id === cm.id ? "on" : ""}">
          <span>${esc(state.expName.get(a.idExpansion) ?? "Promo/altro")} <small class="meta">#${a.id}</small><br>
          <small>${formatEur(a.trend)} · foil ${formatEur(a.trendFoil)}</small></span>
          ${db && state.session && state.userReady ? (a.id === cm.id ? `<small>in uso</small>` : `<button class="btn" data-override="${a.id}">Usa questa</button>`) : ""}</div>`).join("")}
          ${state.overrides.has(c.id) ? `<button class="btn" data-override="">Torna alla scelta automatica</button>` : ""}</div>` : ""}
    </div></div>`;
}

function viewProducts() {
  if (state.setId == null) { location.hash = "#/sets"; return ""; }
  const inSet = (p) => state.setId === "all" || p.setId === state.setId;
  const row = (p, fmt) => `<a class="item" href="${esc(p.url)}" target="_blank" rel="noopener">
    ${p.img ? `<img src="${esc(p.img)}" alt="" loading="lazy">` : `<span></span>`}
    <div>${esc(p.name)}<div class="sub">${p.source === "cm" ? "Cardmarket" : "TCGplayer"}</div></div>
    <div class="val">${fmt(p.price)}</div></a>`;
  const tcg = state.products.filter((p) => p.source === "tcg" && inSet(p));
  const cm = state.products.filter((p) => p.source === "cm" && inSet(p));
  return `<h1>Prodotti · ${esc(setLabel())}</h1>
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
    <h2>Backup</h2><div class="row"><button class="btn" data-export>Esporta</button>
      <label class="btn">Importa<input type="file" accept="application/json" data-import hidden></label>
      <button class="btn" data-logout>Esci</button></div>`;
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
  return `<h1>${esc(b.name)}</h1><div class="stat"><div><b>${formatEur(binderValue(b))}</b><small>valore</small></div></div>
    <div class="list">${b.cards.map((x) => { const c = state.cardsById.get(x.card_id);
      return `<div class="item">${c?.img ? `<img src="${esc(c.img)}" alt="" loading="lazy">` : "<span></span>"}
        <div><a href="#/card/${x.card_id}">${esc(c?.name ?? `Carta non trovata (#${x.card_id})`)}</a><div class="sub">${x.foil ? "foil" : "normale"}</div></div>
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
    ? `<a href="#/collection" class="acct">👤</a>` : `<a href="#/collection" class="btn small primary">Accedi</a>`;
  for (const a of document.querySelectorAll(".tabs a")) a.classList.toggle("on", a.dataset.tab === route || (route === "card" && a.dataset.tab === "cards") || (route === "binder" && a.dataset.tab === "binders"));
  const views = { sets: viewSets, cards: viewCards, card: viewCard, products: viewProducts, collection: viewCollection, binders: viewBinders, binder: viewBinder };
  $view.innerHTML = (views[route] ?? viewSets)(arg);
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
  const t = ev.target.closest("[data-zoom],[data-retry],[data-more],[data-qty],[data-override],[data-addbinder],[data-bq],[data-rename],[data-delbinder],[data-export],[data-logout]");
  if (!t) return;
  const cardId = +location.hash.split("/")[2];
  if (t.dataset.zoom) {
    const d = document.getElementById("zoom"), img = d.querySelector("img");
    img.src = t.dataset.zoom; img.alt = t.getAttribute("aria-label"); d.showModal();
  } else if (t.dataset.retry != null) { await reloadUserData(); render(); }
  else if (t.dataset.more != null) { state.shown += PAGE; render(); }
  else if (t.dataset.qty) changeQty(cardId, t.dataset.qty, +t.dataset.d);
  else if (t.dataset.override != null) run(() => db.setOverride(cardId, t.dataset.override ? +t.dataset.override : null));
  else if (t.dataset.addbinder != null) {
    const bid = document.getElementById("binderSel").value, foil = document.getElementById("binderFoil").checked;
    const cur = state.binders.find((b) => b.id === bid)?.cards.find((x) => x.card_id === cardId && x.foil === foil)?.qty ?? 0;
    run(() => db.setBinderCard(bid, cardId, foil, cur + 1)).then(() => toast("Aggiunta al raccoglitore"));
  } else if (t.dataset.bq) {
    const bid = location.hash.split("/")[2], foil = t.dataset.foil === "true", id = +t.dataset.bq;
    const cur = state.binders.find((b) => b.id === bid).cards.find((x) => x.card_id === id && x.foil === foil).qty;
    run(() => db.setBinderCard(bid, id, foil, Math.max(0, cur + +t.dataset.d)));
  } else if (t.dataset.rename) { const n = prompt("Nuovo nome"); if (n?.trim()) run(() => db.renameBinder(t.dataset.rename, n.trim())); }
  else if (t.dataset.delbinder) { if (confirm("Eliminare il raccoglitore? Le carte nella collezione non vengono toccate.")) run(() => db.deleteBinder(t.dataset.delbinder)).then(() => (location.hash = "#/binders")); }
  else if (t.dataset.export != null) {
    try {
      const blob = new Blob([JSON.stringify(await db.exportAll(), null, 1)], { type: "application/json" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `riftbound-backup-${new Date().toISOString().slice(0, 10)}.json` });
      a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { toast("Errore: " + e.message); }
  } else if (t.dataset.logout != null) { await db.signOut(); state.session = null; state.userReady = false; state.coll = new Map(); state.overrides = new Map(); state.binders = []; render(); }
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
  } else if (ev.target.id === "newBinder") run(() => db.createBinder(fd.get("name").trim()));
});

window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
load().then(() => { if (!location.hash) location.hash = "#/sets"; render(); })
  .catch((e) => { $view.innerHTML = `<p class="empty">Impossibile caricare i dati (${esc(e.message)}).</p>`; });

// Tap anywhere on the enlarged card to close it (Esc also works natively).
document.getElementById("zoom").addEventListener("click", (e) => e.currentTarget.close());
