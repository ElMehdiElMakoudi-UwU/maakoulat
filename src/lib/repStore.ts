"use client";

import { useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import type { RepOp, RepSnapshot } from "@/lib/rep";

// Données de l'espace vendeur dans localStorage, rangées par compte : la file d'un
// vendeur n'est jamais envoyée avec le compte d'un autre.

export type SyncStatus = "idle" | "syncing" | "offline" | "signed_out" | "no_access" | "error";
type Stored = { at: string; data: RepSnapshot };
export interface RepState {
  ready: boolean;
  snapshot: RepSnapshot | null;
  syncedAt: string | null;
  queue: RepOp[];
  status: SyncStatus;
}

const UID = "rep:uid";
const snapKey = (uid: string) => `rep:${uid}:snapshot`;
const queueKey = (uid: string) => `rep:${uid}:queue`;

const EMPTY: RepState = { ready: false, snapshot: null, syncedAt: null, queue: [], status: "idle" };
let state = EMPTY;
const listeners = new Set<() => void>();

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

function refresh(status: SyncStatus = state.status) {
  const uid = localStorage.getItem(UID);
  const stored = uid ? read<Stored | null>(snapKey(uid), null) : null;
  state = { ready: true, snapshot: stored?.data ?? null, syncedAt: stored?.at ?? null, queue: uid ? read<RepOp[]>(queueKey(uid), []) : [], status };
  listeners.forEach((l) => l());
}

export function useRepStore(): RepState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => EMPTY);
}

type NewOp = RepOp extends infer O ? (O extends RepOp ? Omit<O, "id" | "made_at" | "error"> : never) : never;

/** Enregistre sur le téléphone puis tente l'envoi. Lève une erreur si le téléphone refuse l'écriture. Rend les identifiants. */
export function addOps(...ops: NewOp[]): string[] {
  const uid = localStorage.getItem(UID);
  if (!uid) throw new Error("no_account");
  const made_at = new Date().toISOString();
  const queue = read<RepOp[]>(queueKey(uid), []);
  const added = ops.map((o) => ({ ...o, id: crypto.randomUUID(), made_at }));
  localStorage.setItem(queueKey(uid), JSON.stringify([...queue, ...added]));
  refresh();
  void sync();
  return added.map((o) => o.id);
}

/** Retire une opération refusée par le serveur. */
export function discardOp(id: string) {
  const uid = localStorage.getItem(UID);
  if (!uid) return;
  localStorage.setItem(queueKey(uid), JSON.stringify(read<RepOp[]>(queueKey(uid), []).filter((o) => o.id !== id || !o.error)));
  refresh();
}

let running: Promise<SyncStatus> | null = null;
let again = false; // opération ajoutée pendant un envoi

export function sync(): Promise<SyncStatus> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let status: SyncStatus;
    do {
      again = false;
      refresh("syncing");
      status = await syncOnce().catch((): SyncStatus => "error");
    } while (again && status === "idle");
    refresh(status);
    return status;
  })().finally(() => { running = null; });
  return running;
}

async function syncOnce(): Promise<SyncStatus> {
  if (!navigator.onLine) return "offline";
  const supabase = createClient();
  const { data: { session }, error: authError } = await supabase.auth.getSession();
  if (!session) return authError?.name === "AuthRetryableFetchError" ? "offline" : "signed_out";
  const uid = session.user.id;
  localStorage.setItem(UID, uid);

  const sent = read<RepOp[]>(queueKey(uid), []);
  const { data, error, status } = await supabase.rpc("rep_sync", { p_ops: sent }).abortSignal(AbortSignal.timeout(30000));
  if (error) {
    if (error.message.includes("not_a_rep") || error.code === "PGRST202") {
      localStorage.removeItem(snapKey(uid)); // accès retiré : plus de clients sur ce téléphone
      return "no_access";
    }
    return status === 401 ? "signed_out" : status === 0 ? "offline" : "error";
  }

  const { results, ...snapshot } = data as RepSnapshot & { results: { id: string; ok: boolean; error?: string }[] };
  const byId = new Map(results.map((r) => [r.id, r]));
  // Relue ici : une vente a pu être ajoutée pendant l'envoi.
  const queue = read<RepOp[]>(queueKey(uid), [])
    .filter((o) => !byId.get(o.id)?.ok)
    .map((o) => (byId.has(o.id) ? { ...o, error: byId.get(o.id)!.error } : o));
  localStorage.setItem(snapKey(uid), JSON.stringify({ at: new Date().toISOString(), data: snapshot } satisfies Stored));
  localStorage.setItem(queueKey(uid), JSON.stringify(queue));
  return "idle";
}

/** Lance la synchronisation automatique ; à appeler une fois, au montage. */
export function startSync() {
  refresh();
  void sync();
  void navigator.storage?.persist?.();
  const onOnline = () => void sync();
  const onOffline = () => refresh("offline");
  const onVisible = () => { if (document.visibilityState === "visible") void sync(); };
  const onStorage = () => refresh();
  // Le téléphone peut se dire connecté sans réseau réel : on réessaie tant qu'il reste des opérations.
  const timer = setInterval(() => { if (state.queue.length) void sync(); }, 30000);
  addEventListener("online", onOnline);
  addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onVisible);
  addEventListener("storage", onStorage);
  return () => {
    clearInterval(timer);
    removeEventListener("online", onOnline);
    removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", onVisible);
    removeEventListener("storage", onStorage);
  };
}

/** Déconnexion : refusée tant que des opérations n'ont pas été envoyées. */
export async function signOut(): Promise<boolean> {
  await sync();
  if (state.queue.length) return false;
  const uid = localStorage.getItem(UID);
  if (uid) [snapKey(uid), queueKey(uid), UID].forEach((k) => localStorage.removeItem(k));
  await createClient().auth.signOut({ scope: "local" });
  return true;
}

/**
 * Met la page et ses fichiers en cache pour l'ouverture sans internet (servis par public/sw.js).
 * La page n'est remplacée qu'une fois tous ses fichiers présents : une coupure en plein
 * téléchargement laisse l'ancienne version utilisable.
 */
export async function installOffline() {
  if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
  await navigator.serviceWorker.register("/sw.js", { scope: "/vendeur" });
  const page = await fetch("/vendeur", { cache: "no-store" });
  if (!page.ok || page.redirected) return;
  const html = await page.clone().text();
  const files = new Set([
    ...(html.match(/\/_next\/static\/[^"'\\\s)]+/g) ?? []),
    ...performance.getEntriesByType("resource").map((r) => new URL(r.name)).filter((u) => u.origin === location.origin && u.pathname.startsWith("/_next/static/")).map((u) => u.pathname + u.search),
    "/logo-maakoulat.jpeg",
  ]);
  const cache = await caches.open("vendeur");
  await Promise.all([...files].map(async (f) => { if (!(await cache.match(f))) await cache.add(f); }));
  await cache.put("/vendeur", page);
  for (const req of await cache.keys()) {
    const u = new URL(req.url);
    if (u.pathname.startsWith("/_next/static/") && !u.pathname.includes("/media/") && !files.has(u.pathname + u.search)) await cache.delete(req);
  }
}
