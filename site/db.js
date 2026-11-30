// Supabase access: auth, collection, binders, Cardmarket overrides, backup. Every function throws on error.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js?v=__V__";
import { checkBackup } from "./lib.js?v=__V__";

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

// Supabase returns at most 1000 rows per request, so read in pages.
async function selectAll(table, cols) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = ok(await sb.from(table).select(cols).range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export async function getSession() { return ok(await sb.auth.getSession()).session; }
export async function signIn(email, password) { return ok(await sb.auth.signInWithPassword({ email, password })).session; }
export async function signOut() { ok(await sb.auth.signOut()); }

export async function loadAll() {
  const [coll, ov, binders, bc, wish] = await Promise.all([
    selectAll("collection", "card_id,qty,qty_foil"),
    selectAll("cm_override", "card_id,cm_id"),
    selectAll("binders", "id,name,created_at"),
    selectAll("binder_cards", "binder_id,card_id,foil,qty"),
    // Until the wishlist table is created on Supabase, don't block the collection: treat it as empty.
    selectAll("wishlist", "card_id,added_at").catch(() => []),
  ]);
  return {
    coll: new Map(coll.map((r) => [r.card_id, { qty: r.qty, qty_foil: r.qty_foil }])),
    overrides: new Map(ov.map((r) => [r.card_id, r.cm_id])),
    binders: binders.sort((a, b) => a.name.localeCompare(b.name))
      .map((b) => ({ ...b, cards: bc.filter((x) => x.binder_id === b.id) })),
    wishlist: new Map(wish.map((r) => [r.card_id, r.added_at])),
  };
}

export async function setQty(cardId, qty, qtyFoil) {
  if (!qty && !qtyFoil) ok(await sb.from("collection").delete().eq("card_id", cardId));
  else ok(await sb.from("collection").upsert({ card_id: cardId, qty, qty_foil: qtyFoil }));
}

export async function setOverride(cardId, cmId) {
  if (cmId == null) ok(await sb.from("cm_override").delete().eq("card_id", cardId));
  else ok(await sb.from("cm_override").upsert({ card_id: cardId, cm_id: cmId }));
}

export async function createBinder(name) { ok(await sb.from("binders").insert({ name })); }
export async function renameBinder(id, name) { ok(await sb.from("binders").update({ name }).eq("id", id)); }
export async function deleteBinder(id) { ok(await sb.from("binders").delete().eq("id", id)); }
export async function setBinderCard(binderId, cardId, foil, qty) {
  if (qty <= 0) ok(await sb.from("binder_cards").delete().match({ binder_id: binderId, card_id: cardId, foil }));
  else ok(await sb.from("binder_cards").upsert({ binder_id: binderId, card_id: cardId, foil, qty }));
}

export async function setWish(cardId, on) {
  if (on) ok(await sb.from("wishlist").upsert({ card_id: cardId }));
  else ok(await sb.from("wishlist").delete().eq("card_id", cardId));
}

export async function exportAll() {
  const { coll, overrides, binders, wishlist } = await loadAll();
  return {
    app: "riftbound-tracker", version: 1, exportedAt: new Date().toISOString(),
    collection: [...coll].map(([card_id, e]) => ({ card_id, ...e })),
    overrides: [...overrides].map(([card_id, cm_id]) => ({ card_id, cm_id })),
    binders: binders.map((b) => ({ name: b.name, cards: b.cards.map(({ card_id, foil, qty }) => ({ card_id, foil, qty })) })),
    wishlist: [...wishlist.keys()].map((card_id) => ({ card_id })),
  };
}

// Replaces everything. The file is fully validated before anything is deleted.
export async function importAll(raw) {
  const o = checkBackup(raw);
  ok(await sb.from("collection").delete().gte("card_id", 0));
  ok(await sb.from("cm_override").delete().gte("card_id", 0));
  ok(await sb.from("binders").delete().not("id", "is", null));
  ok(await sb.from("wishlist").delete().gte("card_id", 0));
  const rows = o.collection.filter((r) => r.qty || r.qty_foil);
  for (let i = 0; i < rows.length; i += 500) ok(await sb.from("collection").insert(rows.slice(i, i + 500)));
  if (o.overrides.length) ok(await sb.from("cm_override").insert(o.overrides));
  if (o.wishlist.length) ok(await sb.from("wishlist").insert(o.wishlist));
  for (const b of o.binders) {
    const [created] = ok(await sb.from("binders").insert({ name: b.name }).select("id"));
    if (b.cards.length) ok(await sb.from("binder_cards").insert(b.cards.map((c) => ({ ...c, binder_id: created.id }))));
  }
}
