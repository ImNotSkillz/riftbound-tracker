# Riftbound Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App web personale (PC + telefono) per carte, collezione, raccoglitori e prodotti Riftbound con prezzi Cardmarket e TCGplayer aggiornati ogni giorno e abbinati correttamente alle varianti.

**Architecture:** Uno script Node senza dipendenze scarica ogni giorno TCGCSV (catalogo + prezzi TCGplayer) e i file pubblici Cardmarket, abbina i prezzi Cardmarket alle varianti e scrive JSON statici. Un frontend HTML/JS senza build li legge; collezione, raccoglitori e correzioni manuali stanno su Supabase. GitHub Actions esegue il job e pubblica su GitHub Pages.

**Tech Stack:** Node 22 (`node --test`, `fetch` nativo), HTML/CSS/JS ES modules, `@supabase/supabase-js@2` da `https://esm.sh`, Supabase (Postgres + Auth + RLS), GitHub Actions + Pages.

**Spec:** `docs/superpowers/specs/2026-11-30-riftbound-tracker-design.md`

## Global Constraints

- Nessuna dipendenza npm nel progetto; nessun costo; niente scraping HTML.
- TCGCSV: categoria `89`; URL `https://tcgcsv.com/tcgplayer/89/groups`, `/89/{groupId}/products`, `/89/{groupId}/prices`; header `User-Agent: riftbound-personal-tracker`; 300 ms di pausa tra richieste.
- Cardmarket: gioco `22`; `https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_22.json`, `.../products_nonsingles_22.json`, `https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_22.json`.
- `card_id` = `productId` TCGplayer (numero).
- Interfaccia in italiano; nomi carte in inglese; € per Cardmarket, $ per TCGplayer, nessuna conversione.
- Prezzo mancante = `null`, mostrato "—", vale 0 nei totali (mai `NaN`).
- Valore copia: normale → `cm.trend`; foil → `cm.trendFoil ?? cm.trend`.
- % posseduta: carte del gruppo con `qty + qty_foil > 0` / tutte le carte del gruppo (varianti incluse).
- Link Cardmarket: `https://www.cardmarket.com/it/Riftbound/Products/Search?searchString=<encodeURIComponent(nome base)>`.

## Review Focus

- Espansione nuova presente su TCGCSV ma non ancora su Cardmarket → carte visibili con prezzo TCGplayer, Cardmarket "non disponibile", `cm.status = "none"`, nessun crash (test in Task 2).
- Una fonte giù o vuota → il build fallisce prima del deploy e resta online il sito del giorno prima (test in Task 3).
- Carta presente in collezione ma sparita dal catalogo → riga "carta non trovata" con le quantità, non cancellata, nessun crash (test in Task 4).
- Prezzi `null` nei file Cardmarket/TCGplayer → "—" e totali senza `NaN` (test in Task 4).
- Errore di rete/sessione scaduta su +/− → quantità torna al valore precedente e appare un messaggio (verifica manuale in Task 6).

---

## File Structure

```
package.json                     scripts: test, build-data, serve
scripts/lib/tcg.mjs              parsing TCGCSV → carte / prodotti
scripts/lib/cardmarket.mjs       mappa espansioni + abbinamento varianti + controlli
scripts/lib/fetch.mjs            fetchJson con UA, pausa, retry
scripts/build-data.mjs           orchestrazione, guardie, scrittura site/data/*
test/fixtures/ogn-jinx.json      dati reali ridotti (OGN, Jinx)
test/*.test.mjs
site/index.html  site/style.css  site/app.js (router + viste)
site/lib.js                      funzioni pure UI (filtri, valori, progress, formattazione)
site/db.js                       Supabase: auth, collezione, raccoglitori, override, export/import
site/config.js                   SUPABASE_URL, SUPABASE_ANON_KEY (pubblici per design)
supabase/schema.sql
.github/workflows/update.yml
docs/SETUP.md                    guida passo-passo per non sviluppatori
```

`site/data/` è generata e in `.gitignore`.

---

### Task 1: Scaffold + parsing TCGCSV

**Files:**
- Create: `package.json`, `.gitignore`, `scripts/lib/tcg.mjs`, `test/fixtures/ogn-jinx.json`, `test/tcg.test.mjs`

**Interfaces:**
- Produces:
  - `normalizeName(s: string): string` — minuscolo, senza accenti (NFD), `’`→`'`, spazi compressi, trim.
  - `baseName(name: string): string` — toglie un suffisso finale ` (…)`.
  - `parseNumber(n: string): {num: number, letter: string, sig: boolean, total: number} | null` — regex `^(\d+)([a-z]?)(\*?)\/(\d+)$`.
  - `variantOf(p: {num,letter,sig,total}): "base"|"alt"|"over"|"sig"` — `sig` se `*`; `alt` se lettera; `over` se `num > total`; altrimenti `base`.
  - `VARIANT_RANK = {base:0, alt:1, over:2, sig:3}`
  - `tcgGroupToData(group, products, prices): {cards: Card[], products: Product[]}` dove
    `Card = {id, setId, name, baseName, number, variant, rarity, type, domain: string[], text, energy, power, might, img, tcgUrl, tcg: {normal: Price|null, foil: Price|null}}`,
    `Price = {market, low, mid}` (numeri o null),
    `Product = {source:"tcg", setId, name, img, url, price: number|null}` (price = marketPrice Normal).
    Una voce con `extendedData` `Number` è una carta, senza è un prodotto. `img` = `imageUrl` con `_200w` → `_400w` (verificare con `curl -I` che `_400w` risponda 200; se no lasciare `_200w`). `text` = `Description` senza tag HTML.

- [ ] **Step 1:** `git init`; `package.json` con `"type":"module"`, scripts `"test":"node --test"`, `"build-data":"node scripts/build-data.mjs"`, `"serve":"npx --yes serve site"`; `.gitignore` con `node_modules`, `site/data/`.
- [ ] **Step 2: Fixture.** Scaricare `https://tcgcsv.com/tcgplayer/89/24344/products` e `/prices`, e i tre file Cardmarket; salvare in `test/fixtures/ogn-jinx.json` solo: `group` (groupId 24344, name "Origins", abbreviation "OGN"), i prodotti/prezzi TCG con nome che inizia per `Jinx` più `Origins - Booster Pack`; i singles Cardmarket con nome che inizia per `Jinx` (tutte le espansioni) e i relativi price guide; i nonsingles Cardmarket di `idExpansion 6286` con nome che contiene `Booster`. Chiavi: `{group, tcgProducts, tcgPrices, cmSingles, cmNonsingles, cmPrices}`.
- [ ] **Step 3: Test (falliscono).** In `test/tcg.test.mjs`:
  - `parseNumber("030a/298")` → `{num:30, letter:"a", sig:false, total:298}`; `parseNumber("301*/298").sig === true`; `parseNumber("abc") === null`.
  - `variantOf` di `030/298`=`base`, `030a/298`=`alt`, `301/298`=`over`, `301*/298`=`sig`.
  - `baseName("Jinx, Loose Cannon (Signature)") === "Jinx, Loose Cannon"`; `normalizeName("  Kai’Sa,  Survivor ") === "kai'sa, survivor"`.
  - `tcgGroupToData` sulla fixture: carta `653098` ha `variant "sig"`, `tcg.foil.market 1510.25`, `tcg.normal null`, `rarity "Showcase"`; `Origins - Booster Pack` è in `products`, non in `cards`; nessuna carta ha `img` contenente `_200w` se `_400w` è stato confermato.
- [ ] **Step 4:** `npm test` → FAIL (modulo mancante).
- [ ] **Step 5:** Implementare `scripts/lib/tcg.mjs`.
- [ ] **Step 6:** `npm test` → PASS.
- [ ] **Step 7:** `git add -A && git commit -m "feat: TCGCSV parsing"`

### Task 2: Abbinamento Cardmarket (il punto critico)

**Files:**
- Create: `scripts/lib/cardmarket.mjs`, `test/cardmarket.test.mjs`

**Interfaces:**
- Consumes: `normalizeName`, `baseName`, `VARIANT_RANK` da Task 1; `Card` da Task 1.
- Produces:
  - `mapExpansions(cardsBySet: Map<setId, Card[]>, cmSingles): Map<setId, idExpansion>` — per ogni set, l'`idExpansion` con più nomi base normalizzati in comune; accettato solo se overlap ≥ 50% dei nomi base distinti del set.
  - `attachCardmarket(cards: Card[], idExpansion: number|undefined, cmSingles, cmPriceById: Map): void` — aggiunge a ogni carta
    `cm = {id, trend, low, avg30, trendFoil, lowFoil, avg30Foil, status: "ok"|"check"|"none", alternatives: CmAlt[]}`,
    `CmAlt = {id, idExpansion, trend, trendFoil}`.

Algoritmo (per gruppo di carte con stesso `normalizeName(baseName)` nel set):
```
cmList = singles dell'espansione con quel nome, ordinati per idProduct crescente
tcgList = carte del gruppo ordinate per (VARIANT_RANK, number)
se cmList vuota           → status "none", campi prezzo null
abbina per indice i: tcgList[i] ↔ cmList[i] (se esiste, altrimenti "none")
status "check" per tutto il gruppo se cmList.length != tcgList.length
controllo rapporto per ogni coppia: tcgPrice = tcg.normal?.market ?? tcg.foil?.market;
  cmPrice = (tcg.normal ? trend : (trendFoil ?? trend));
  se entrambi ≥ 1 e cmPrice/tcgPrice ∉ [0.2, 5] → "check"
alternatives = tutti i singles Cardmarket (qualsiasi espansione) con stesso nome normalizzato,
  solo se sono più di 1 o status != "ok"; max 12, ordinati per idProduct
```

- [ ] **Step 1: Test (falliscono)** in `test/cardmarket.test.mjs`, sulla fixture:
  - `mapExpansions` mappa OGN (24344) → `6286`.
  - `Jinx, Loose Cannon`: base `653049` → `cm.id 847451`, over `653097` → `847503`, sig `653098` → `847504`; tutti `status "ok"`.
  - `Jinx, Demolitionist` base `652802` → `847146`, alt `652803` → `847147`.
  - Gruppo con 2 TCG e 3 CM (fixture modificata in memoria aggiungendo un single) → tutti `"check"`.
  - Prezzo CM moltiplicato ×10 su una coppia con entrambi ≥1 → quella carta `"check"`.
  - Set senza espansione mappata (`idExpansion undefined`) → tutte `status "none"`, `cm.trend === null`, nessuna eccezione.
  - Carta con `"check"` ha `alternatives.length ≥ 1` con `trend` numerico o null.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementare `scripts/lib/cardmarket.mjs`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** `git commit -am "feat: Cardmarket variant matching with checks"`

### Task 3: Script di build + guardie + report

**Files:**
- Create: `scripts/lib/fetch.mjs`, `scripts/build-data.mjs`, `test/build.test.mjs`

**Interfaces:**
- Consumes: Task 1 e 2.
- Produces:
  - `fetchJson(url: string): Promise<any>` — UA del vincolo globale, 3 tentativi, pausa 300 ms dopo ogni richiesta TCGCSV.
  - `assemble({groups, tcgByGroup: Map<groupId,{products,prices}>, cmSingles, cmNonsingles, cmPrices}): {sets, cards, products, report}`
    - `sets`: `[{id: groupId, code: abbreviation, name, publishedOn, cardCount}]`, ordinati per `publishedOn` decrescente.
    - `products`: prodotti TCG + nonsingles Cardmarket delle espansioni mappate (`{source:"cm", setId, name, img:null, url:<link ricerca>, price: trend}`); nonsingles di espansioni non mappate con `setId: null`.
    - `report`: `{generatedAt, cards, ok, check, none, bySet: {[code]: {ok, check, none}}}`.
  - `validate(result)`: lancia errore se `cards.length < 1000`, `sets.length < 5`, o se meno del 50% delle carte ha `cm.status "ok"`.
  - `main()`: scarica tutto, `assemble`, `validate`, scrive `site/data/{sets,cards,products,report}.json`; stampa il report.

- [ ] **Step 1: Test (falliscono):** `assemble` sulla fixture → `report.ok === cards.filter(c=>c.cm.status==="ok").length`; `validate` lancia su `{cards: [], sets: []}`; `validate` lancia se nessuna carta è "ok".
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** implementare. **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Build reale:** `npm run build-data`. Atteso: nessun errore; report con `ok` ≥ 80% delle carte dei set mappati. Leggere `bySet`: per ogni set con molti `check`, campionare 5 carte e confrontare a mano i prezzi con le pagine Cardmarket; se la regola d'ordine fallisce in modo sistematico per un set, fermarsi e riportarlo all'utente (non inventare regole nuove senza dati).
- [ ] **Step 6:** `git commit -am "feat: daily data build with guards and match report"`

### Task 4: Funzioni pure del frontend

**Files:**
- Create: `site/lib.js`, `test/lib.test.mjs`

**Interfaces:**
- Produces:
  - `formatEur(v: number|null): string` → `"—"` se null, altrimenti `Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR"})`; `formatUsd` idem in `en-US`/`USD`.
  - `effectiveCm(card, overrides: Map<cardId, cmId>): cm` — se c'è override, prende i prezzi dall'`alternatives` corrispondente e `status "ok"`.
  - `copyValue(card, qty, qtyFoil, overrides): number` — vincolo globale, null → 0.
  - `filterCards(cards, f: {setId?, q?, rarity?, type?, domain?, variant?, owned?: "yes"|"no"}, coll: Map<cardId,{qty,qty_foil}>): Card[]`
  - `sortCards(cards, by: "number"|"name"|"price"): Card[]`
  - `setProgress(cards, setId, coll): {owned, total, pct}`
  - `collectionRows(coll, cardsById): {card: Card|null, cardId, qty, qty_foil}[]` — `card null` se sparita.
- [ ] **Step 1: Test (falliscono):** `formatEur(null) === "—"`; `copyValue` con `trend null, trendFoil null` → `0` (non NaN); `copyValue` con `trend 2, trendFoil 5`, qty 1, foil 2 → `12`; `trendFoil null` usa `trend`; override sceglie prezzi dell'alternativa; `setProgress` conta posseduta una carta con solo foil; `collectionRows` con id inesistente → riga con `card null` e quantità intatte; `filterCards` con `owned:"no"` esclude le possedute.
- [ ] **Step 2–4:** FAIL → implementare → PASS.
- [ ] **Step 5:** `git commit -am "feat: frontend pure helpers"`

### Task 5: Frontend in sola lettura (espansioni, carte, scheda, prodotti)

**Files:**
- Create: `site/index.html`, `site/style.css`, `site/app.js`

**Interfaces:**
- Consumes: `site/lib.js`; `site/data/*.json` da Task 3. In questo task la collezione è una `Map` vuota e gli override una `Map` vuota (Task 6 li collega).

Router a hash: `#/sets` (default all'apertura) · `#/cards` · `#/card/:id` · `#/collection` · `#/binders` · `#/binder/:id` · `#/products`. Set selezionato salvato in `localStorage["set"]` ("all" = Tutte). Barra in basso: Carte · Collezione · Raccoglitori · Prodotti; intestazione con nome espansione che riporta a `#/sets`. Mobile-first, griglia 3 colonne su telefono, `loading="lazy"` sulle immagini.

- Scheda carta: immagine, testo, rarità, numero; blocco Cardmarket (trend, low, avg30, trend foil) con badge **"Da verificare"** se `status "check"` e **"Non disponibile su Cardmarket"** se `"none"`; blocco TCGplayer (market/low normal e foil, $); pulsanti "Compra su Cardmarket" (link ricerca) e "Compra su TCGplayer" (`tcgUrl`); se `alternatives` non vuota, sezione "Versione Cardmarket sbagliata?" con l'elenco (id, espansione, trend, trend foil) — il pulsante "Usa questa" è collegato in Task 6.
- Prodotti: elenco per set selezionato, sezione TCGplayer e sezione Cardmarket, link in nuova scheda (`target="_blank" rel="noopener"`).

- [ ] **Step 1:** Implementare.
- [ ] **Step 2: Verifica:** `npm run build-data` poi `npm run serve`; aprire con viewport telefono (390×844): all'apertura c'è la lista espansioni; scegliendo OGN la griglia mostra le carte; filtri rarità/variante funzionano; scheda `Jinx, Loose Cannon (Signature)` mostra ~564 € e $1510 e i due link; un set senza Cardmarket mostra il badge "Non disponibile". Nessun errore in console.
- [ ] **Step 3:** `git add -A && git commit -m "feat: read-only frontend"`

### Task 6: Supabase — login, collezione, raccoglitori, correzioni, backup

**Files:**
- Create: `supabase/schema.sql`, `site/db.js`, `site/config.js`, `docs/SETUP.md` (sezione Supabase)
- Modify: `site/app.js`

**Interfaces:**
- Produces (`site/db.js`, tutte async, lanciano su errore):
  `signIn(email, password)`, `signOut()`, `getSession()`,
  `loadAll(): {coll: Map, overrides: Map, binders: Binder[]}`,
  `setQty(cardId, qty, qtyFoil)` (upsert; elimina la riga se entrambi 0),
  `setOverride(cardId, cmId|null)`,
  `createBinder(name)`, `renameBinder(id, name)`, `deleteBinder(id)`, `setBinderCard(binderId, cardId, foil, qty)`,
  `exportAll(): object`, `importAll(obj)` (sostituisce tutto dopo `confirm()`).

`schema.sql`: tabelle `collection(user_id uuid default auth.uid(), card_id bigint, qty int ≥0, qty_foil int ≥0, PK(user_id,card_id))`, `binders(id uuid default gen_random_uuid() PK, user_id uuid default auth.uid(), name text, created_at timestamptz default now())`, `binder_cards(binder_id uuid references binders on delete cascade, card_id bigint, foil bool, qty int ≥1, PK(binder_id,card_id,foil))`, `cm_override(user_id uuid default auth.uid(), card_id bigint, cm_id bigint, PK(user_id,card_id))`. RLS attiva su tutte; policy `user_id = auth.uid()` (per `binder_cards` tramite `exists` sul binder).

- Senza sessione l'app mostra il login (email + password). +/− aggiorna subito la UI e la ripristina con messaggio se `setQty` fallisce. Collezione: valore totale, % per set, righe "carta non trovata". Raccoglitori: lista con valore, crea/rinomina/elimina (con conferma), aggiunta carte dalla scheda carta. "Usa questa" in scheda carta → `setOverride`. Collezione: pulsanti Esporta (download JSON) / Importa.
- `docs/SETUP.md` sezione 1: creare account Supabase (senza carta), progetto, incollare `schema.sql` nell'SQL editor, creare l'utente da Authentication → Users, disattivare "Allow new users to sign up", copiare URL e anon key in `site/config.js`.

- [ ] **Step 1:** Implementare.
- [ ] **Step 2: Pausa utente:** chiedere all'utente di seguire `docs/SETUP.md` sezione 1 e di fornire URL e anon key.
- [ ] **Step 3: Verifica** (serve locale, telefono e PC): login; +1 normale e +1 foil su una carta → valore totale aumenta di `trend + trendFoil`; ricaricare → quantità persistono; da un secondo browser stesse quantità; disattivare la rete e premere + → quantità ripristinata e messaggio; creare raccoglitore "Wishlist", aggiungere una carta non posseduta; override su una carta "check" → prezzo cambia e resta dopo ricarica; Esporta → Importa ripristina lo stato.
- [ ] **Step 4:** `git add -A && git commit -m "feat: Supabase collection, binders, overrides, backup"`

### Task 7: Aggiornamento giornaliero e pubblicazione

**Files:**
- Create: `.github/workflows/update.yml`
- Modify: `docs/SETUP.md` (sezione GitHub)

Workflow: trigger `schedule: cron "0 21 * * *"`, `workflow_dispatch`, `push` su `main`. Job: checkout → setup-node 22 → `npm test` → `npm run build-data` → keep-alive `curl -fsS "$SUPABASE_URL/rest/v1/binders?select=id&limit=1" -H "apikey: $SUPABASE_ANON_KEY"` (secrets) → `actions/upload-pages-artifact` di `site/` → `actions/deploy-pages`. Permessi `pages: write`, `id-token: write`. Se un passo fallisce non si pubblica (resta la versione precedente).

`docs/SETUP.md` sezione 2: creare account GitHub, repository pubblico, caricare il progetto (`git remote add` + `git push`, comandi esatti), Settings → Pages → Source "GitHub Actions", Settings → Secrets → `SUPABASE_URL`, `SUPABASE_ANON_KEY`, avviare il workflow a mano la prima volta, aprire l'URL dal telefono e aggiungerlo alla schermata Home.

- [ ] **Step 1:** Implementare.
- [ ] **Step 2: Pausa utente:** l'utente segue la sezione 2 (con assistenza).
- [ ] **Step 3: Verifica:** il run manuale è verde; l'URL Pages apre l'app dal telefono; `data/report.json` online ha `generatedAt` di oggi.
- [ ] **Step 4:** `git commit -am "ci: daily data update and Pages deploy" && git push`
