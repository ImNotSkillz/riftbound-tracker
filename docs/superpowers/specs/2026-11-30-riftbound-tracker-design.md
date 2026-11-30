# Riftbound Tracker — Design

Data: 2026-11-30 · Stato: approvato 2026-11-30

## Intento

App web personale (un solo utente) per seguire tutte le espansioni di Riftbound, attuali e future:
consultare le carte, tenere la propria collezione e liste personali, vedere i prezzi Cardmarket e
TCGplayer e raggiungere i siti dove comprare carte e prodotti sigillati. Si usa da PC e da telefono,
anche fuori casa, con la stessa collezione su entrambi.

## Obiettivi

- All'apertura: **selettore di espansione** (nome, codice, numero carte, % posseduta). L'espansione
  scelta fa da contesto per "Carte" e "Prodotti"; si cambia dall'intestazione. Esiste anche "Tutte".
- **Carte**: griglia di immagini; ricerca per nome; filtri per espansione, rarità, tipo, dominio,
  varianti (alt art / overnumbered / signature), posseduta/mancante; ordinamento per numero, nome, prezzo.
  Scheda carta: immagine grande, testo, prezzi Cardmarket (trend, low, avg30, trend foil) e
  TCGplayer (market/mid, normal e foil, in $), link d'acquisto, +/− quantità normale e foil.
- **Collezione**: quantità normale + foil per carta; valore totale (trend Cardmarket); % completamento
  per espansione.
- **Raccoglitori**: liste con nome (es. "Da scambiare", "Wishlist", "Mazzo Jinx"), contenenti
  carte con quantità e flag foil; valore totale della lista. Indipendenti dalla collezione.
- **Prodotti**: prodotti sigillati (booster, box, mazzi, bundle) per espansione, con immagine
  (quando c'è), prezzo e link al sito d'acquisto.
- Espansioni nuove compaiono da sole quando le fonti le aggiungono.
- Tutto gratuito, senza carta di credito.

## Non-obiettivi (per ora)

- Condizioni e lingua delle copie; prezzi in tempo reale (aggiornamento giornaliero);
  storico prezzi/grafici; multi-utente; uso offline; costruttore di mazzi; nomi carte in italiano.

## Anti-obiettivi

- Scraping delle pagine HTML di Cardmarket/TCGplayer (fragile, contro i termini d'uso).
- Perdere dati della collezione.
- Qualsiasi costo ricorrente.

## Vincoli e fonti dati (verificate il 2026-11-30)

| Fonte | Cosa dà | Note |
|---|---|---|
| ~~Riftcodex~~ (scartato, incompleto) | `/cards` (paginato, `size` max 100), `/sets` | Nessuna chiave. Carta: `id`, `name`, `riftbound_id`, `tcgplayer_id`, `collector_number`, `classification{type,supertype,rarity,domain}`, `set{set_id,label}`, `media{image_url}`, `metadata{alternate_art,overnumbered,signature}`. Set: `set_id`, `name`, `card_count`, `tcgplayer_id`, `cardmarket_id` (stringa o array), `published_on`. |
| Cardmarket file pubblici, gioco **22** | `productCatalog/productList/products_singles_22.json`, `products_nonsingles_22.json`, `productCatalog/priceGuide/price_guide_22.json` su `downloads.s3.cardmarket.com` | Giornalieri. Prodotti: `idProduct`, `name`, `idCategory`, `categoryName`, `idExpansion`. Prezzi: `idProduct`, `avg`, `low`, `trend`, `avg7`, `avg30`, `*-foil`. **Nessun numero di collezione, nessuna URL, nessuna immagine.** |
| TCGCSV (mirror TCGplayer), categoria **89** | `/tcgplayer/89/groups`, `/{groupId}/products`, `/{groupId}/prices` | Giornaliero ~20:00 UTC. Prodotti con `imageUrl` e `url` diretta; prezzi per `productId` + `subTypeName` (Normal/Foil), `marketPrice`, `midPrice`. Include i sigillati. Chiede User-Agent identificativo e pausa tra richieste. |

## Approcci considerati

1. **Sito statico + collezione nel browser (localStorage)**: il più semplice, ma telefono e PC hanno
   collezioni separate (export/import manuale).
2. **Sito statico + collezione su Supabase (piano gratuito)** — **scelto**. Stessa collezione ovunque,
   anche fuori casa; serve un account gratuito Supabase e uno GitHub, nessuna carta di credito.
3. **Server sul PC di casa**: funziona solo con PC acceso e telefono sul Wi‑Fi di casa.

L'utente ha scelto il 2 a condizione che sia del tutto gratuito senza carta: verificato.

## Architettura (scelte mie, correggibili)

- **Repository GitHub pubblico** → **GitHub Pages** (gratis). Il codice e i dati di catalogo/prezzi
  sono pubblici; la collezione no (vive su Supabase protetta).
- **Job giornaliero (GitHub Actions, cron ~21:00 UTC)**: uno script Node senza dipendenze scarica
  le tre fonti, le unisce e scrive JSON statici in `site/data/` (es. `sets.json`, `cards.json`,
  `products.json`), poi pubblica su Pages. Lo stesso job fa una lettura su Supabase per evitare
  la pausa per inattività (7 giorni) dei progetti gratuiti.
- **Frontend**: HTML/CSS/JS senza build step; `@supabase/supabase-js` da CDN. Mobile-first,
  barra di navigazione in basso (Carte · Collezione · Raccoglitori · Prodotti), interfaccia in italiano.
- **Supabase**: login con email + password (account creato una volta, poi registrazioni disattivate).
  Tabelle con Row Level Security su `user_id = auth.uid()`:
  - `collection(user_id, card_id, qty, qty_foil)` — PK `(user_id, card_id)`
  - `binders(id, user_id, name, created_at)`
  - `binder_cards(binder_id, card_id, foil, qty)` — PK `(binder_id, card_id, foil)`
  `card_id` = `productId` TCGplayer (stabile).
- **Catalogo carte = TCGCSV, non Riftcodex** (cambio dopo verifica sui dati reali, 2026-11-30):
  Riftcodex ha solo 8 set e alcuni senza id (Vendetta senza id TCGplayer/Cardmarket; Radiance,
  Legacy, Secret Garden assenti), mentre TCGCSV ha tutti i 15 gruppi. Ogni prodotto TCGCSV con
  `extendedData.Number` è una carta; senza `Number` è un prodotto sigillato. Il nome distingue già
  le varianti: `(Alternate Art)`, `(Overnumbered)`, `(Signature)`; `Number` es. `030`, `030a`,
  `301`, `301*`. Campi usati: Rarity, Number, Card Type, Domain, Description, Energy/Power Cost, Might.
  Immagine: `imageUrl` (variante più grande sostituendo `_200w`). `card_id` = `productId` TCGplayer.
  Riftcodex non serve più.
- **Prezzi TCGplayer**: per `productId` + `subTypeName` (Normal / Foil) → esatti.
- **Prezzi Cardmarket — il punto critico**. I file Cardmarket non distinguono le varianti nel nome
  (es. tre prodotti "Jinx, Loose Cannon" nella stessa espansione). Regole:
  1. **Espansione Cardmarket ↔ gruppo TCGplayer**: automatico, per sovrapposizione dei nomi carta
     (l'espansione Cardmarket con più nomi in comune col gruppo); nessuna mappa a mano.
  2. **Dentro l'espansione**, per ogni nome base: prodotti Cardmarket ordinati per `idProduct`
     crescente ↔ versioni TCGplayer ordinate base → `a` (alt art) → overnumbered → `*` (signature).
     Verificato su OGN: Jinx Loose Cannon 0,22 € / 44,99 € / 564 € ↔ $0,25 / $85,86 / $1510.
  3. **Controllo di coerenza**: se il numero di versioni differisce, o il rapporto tra prezzo
     Cardmarket (€) e TCGplayer ($) è fuori da 0,2×–5× quando entrambi superano 1, il prezzo
     Cardmarket è marcato **"da verificare"** e mostrato con un avviso (non nascosto).
  4. **Correzione manuale dall'app**: nella scheda carta si può scegliere quale prodotto
     Cardmarket è quello giusto tra quelli con lo stesso nome (mostrando il prezzo di ciascuno);
     la scelta è salvata su Supabase (`cm_override(user_id, card_id, cm_id)`) e vince sulla regola.
  5. Lo script di build produce un **report di abbinamento** (quante carte abbinate, "da verificare",
     senza prezzo) e ha test sui casi reali di OGN.
- **Link d'acquisto**: TCGplayer → `url` del prodotto; Cardmarket → pagina di ricerca
  `https://www.cardmarket.com/it/Riftbound/Products/Search?searchString=<nome>`.
- **Prodotti**: sigillati da Cardmarket (`products_nonsingles_22` + prezzi) e da TCGCSV (prodotti
  dei gruppi senza campo `Number`), mostrati per espansione; abbinamento tra i due
  per nome normalizzato quando possibile, altrimenti voci separate.
- **Valute**: Cardmarket in €, TCGplayer in $ — nessuna conversione.

## Altre scelte mie (dopo la revisione)

- **% posseduta**: denominatore = tutte le carte TCGCSV del gruppo (ogni variante conta a sé);
  una carta è posseduta se `qty + qty_foil > 0`.
- **Valori**: copie normali → `trend` Cardmarket; copie foil → `trend-foil`. Stessa regola per i
  raccoglitori. Se manca il prezzo Cardmarket la carta vale 0 nel totale (e lo si segnala con un conteggio).
- **Backup**: pulsante "Esporta / Importa" (file JSON con collezione e raccoglitori) nella sezione
  Collezione, perché Supabase gratuito non offre backup scaricabili.
- **Dati di prezzo**: non vengono committati nel repository; il job li genera e li pubblica
  direttamente su Pages (artifact di deploy). Il sito resta comunque raggiungibile da chi conosce l'URL.
- **Import iniziale**: non serve, l'utente non ha una collezione registrata altrove (inserimento con +/−).
- **Setup**: l'utente non è sviluppatore; il piano include una guida passo-passo per creare gli
  account GitHub e Supabase, incollare lo schema SQL e attivare Pages.

## Lasciato al builder

- Layout esatto, stile visivo, dimensioni immagini.
- Normalizzazione dei nomi per gli abbinamenti e gestione dei casi limite.
- Cosa fare se una fonte fallisce nel job (mantenere i dati del giorno prima, non pubblicare dati vuoti).
- Gestione di gruppi TCGCSV senza espansione Cardmarket corrispondente (si mostrano senza prezzi).
