"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n";
import { COMPANY } from "@/lib/company";
import { fmtMoney } from "@/lib/format";
import { applyCash, applyLoads, applyQueue, matchClient, moveDate, type RepClient } from "@/lib/rep";
import { installOffline, signOut, startSync, sync, useRepStore, type RepState } from "@/lib/repStore";
import Feedback, { notify } from "@/components/Feedback";
import Icon, { type IconName } from "@/components/Icon";
import InstallButton from "@/components/InstallButton";
import LangToggle from "@/components/LangToggle";
import Loading from "@/components/Loading";
import ThemeToggle from "@/components/ThemeToggle";
import ClientScreen, { BackLink, NewClient } from "@/components/rep/ClientScreen";
import CashScreen from "@/components/rep/CashScreen";
import DayScreen from "@/components/rep/DayScreen";
import ExpensesScreen from "@/components/rep/ExpensesScreen";
import GoalsScreen from "@/components/rep/GoalsScreen";
import Receipt from "@/components/rep/Receipt";
import SaleForm from "@/components/rep/SaleForm";
import StockScreen from "@/components/rep/StockScreen";
import TripsScreen from "@/components/rep/TripsScreen";

// Une seule page, écrans dans l'ancre (#/c/…) : tout s'ouvre sans internet.
const useHash = () =>
  useSyncExternalStore(
    (l) => { addEventListener("hashchange", l); return () => removeEventListener("hashchange", l); },
    () => location.hash, () => "");

const TABS: { href: string; key: string; icon: IconName }[] = [
  { href: "#/", key: "nav_clients", icon: "group" },
  { href: "#/jour", key: "rep_day", icon: "receipt_long" },
  { href: "#/stock", key: "rep_stock", icon: "warehouse" },
  { href: "#/tournees", key: "rep_trips", icon: "airport_shuttle" },
  { href: "#/objectifs", key: "rep_goals", icon: "monitoring" },
];

export default function RepApp() {
  const { t } = useI18n();
  const store = useRepStore();
  const [, screen = "", id = "", sub = ""] = useHash().split("/");
  const view = useMemo(() => (store.snapshot ? applyQueue(store.snapshot, store.queue) : null), [store.snapshot, store.queue]);

  useEffect(() => {
    installOffline().catch((e) => console.error("[offline]", e)); // réessayé à la prochaine ouverture
    return startSync();
  }, []);

  const client = screen === "c" ? view?.clients.find((c) => c.id === id) : undefined;
  const sale = screen === "recu" ? view?.moves.find((m) => m.id === id && m.lines) : undefined;
  const buyer = sale && view?.clients.find((c) => c.id === sale.client_id);
  let body: React.ReactNode;
  if (screen === "compte") body = <Account store={store} />;
  else if (!store.ready || (!view && store.status === "syncing")) body = <Loading />;
  else if (!view || !store.snapshot)
    body = store.status === "signed_out" || store.status === "no_access" ? null : (
      <div className="card p-6 text-center">
        <p>{t("rep_first_load")}</p>
        <button onClick={() => void sync()} className="btn btn-primary mt-4">{t("rep_retry")}</button>
      </div>
    );
  else if (client && sub === "vente") body = <SaleForm key={client.id} client={client} snapshot={store.snapshot} queue={store.queue} />;
  else if (client) body = <ClientScreen key={client.id} client={client} moves={view.moves.filter((m) => m.client_id === client.id)} />;
  else if (sale && buyer) body = <Receipt key={sale.id} sale={sale} client={buyer} seller={store.snapshot.seller.name} />;
  else if (screen === "vente") body = <PickClient clients={view.clients} />;
  else if (screen === "nouveau") body = <NewClient />;
  else if (screen === "jour") body = <DayScreen moves={view.moves} clients={view.clients} queue={store.queue} cash={applyCash(store.snapshot, store.queue)?.sellers.find((s) => s.id === store.snapshot!.seller.id)?.trips[0]?.balance} />;
  else if (screen === "stock") body = <StockScreen key={id} snapshot={store.snapshot} queue={store.queue} id={id} />;
  else if (screen === "tournees") body = <TripsScreen key={id} snapshot={store.snapshot} id={id} />;
  else if (screen === "caisse") body = <CashScreen snapshot={store.snapshot} queue={store.queue} />;
  else if (screen === "depenses") body = <ExpensesScreen snapshot={store.snapshot} queue={store.queue} />;
  else if (screen === "objectifs") body = <GoalsScreen perf={store.snapshot.performance} />;
  else body = <Clients clients={view.clients} />;

  const tab = screen === "caisse" || screen === "depenses" ? "#/jour" : ["jour", "stock", "tournees", "objectifs", "compte"].includes(screen) ? `#/${screen}` : "#/";
  const form = sub === "vente" || (screen === "stock" && !!id); // un bouton occupe déjà le bas de l'écran
  // Demandes auxquelles le responsable du dépôt doit répondre
  const manager = store.snapshot?.seller.depot_manager ? store.snapshot : null;
  const isPending = (x: { status: string }) => x.status === "pending";
  const waiting: Record<string, number> = manager ? {
    "#/stock": applyLoads(manager, store.queue).loads.filter(isPending).length,
    "#/jour": applyCash(manager, store.queue)?.handovers.filter(isPending).length ?? 0,
  } : {};
  return (
    <div className="mx-auto min-h-screen max-w-xl pb-24">
      <header className="sticky top-0 z-20 flex items-center gap-2 bg-background px-4 py-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={COMPANY.logoPath} alt="" className="h-9 w-12 rounded-lg bg-white object-contain" />
        <span className="flex-1 truncate font-medium">{store.snapshot?.seller.name ?? t("appName")}</span>
        <SyncChip store={store} />
        <a href="#/compte" aria-label={t("rep_account")} aria-current={tab === "#/compte" ? "page" : undefined} className="icon-btn h-11 w-11 text-xl"><Icon name="person" /></a>
      </header>
      <main className="px-4 pt-2">
        {store.status === "signed_out" && (
          <div className="card mb-4 p-4">
            <p>{t("rep_signed_out")}</p>
            {/* Navigation complète : le service worker et le proxy décident de la suite */}
            <a href="/login" className="btn btn-primary mt-3">{t("signin")}</a>
          </div>
        )}
        {store.status === "no_access" && <p className="card mb-4 p-4">{t("rep_no_access")}</p>}
        {body}
      </main>
      {!form && (
        <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex max-w-xl">
            {TABS.map((x) => (
              <a key={x.href} href={x.href} aria-current={tab === x.href ? "page" : undefined}
                className={`flex min-h-16 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium ${tab === x.href ? "" : "text-muted"}`}>
                <span className={`relative flex h-8 w-16 items-center justify-center rounded-full text-xl ${tab === x.href ? "bg-primary-container text-on-primary-container" : ""}`}>
                  <Icon name={x.icon} />
                  {waiting[x.href] > 0 && (
                    <span className="absolute end-2 top-0 min-w-5 rounded-full bg-primary px-1 text-center text-xs text-primary-fg" aria-label={`${waiting[x.href]} ${t("load_waiting")}`}>{waiting[x.href]}</span>
                  )}
                </span>
                {t(x.key)}
              </a>
            ))}
          </div>
        </nav>
      )}
      <Feedback />
    </div>
  );
}

function SyncChip({ store }: { store: RepState }) {
  const { t } = useI18n();
  const n = store.queue.length;
  const [icon, label]: [IconName, string] =
    n && store.status !== "syncing" ? ["schedule", `${n} ${t("rep_pending")}`]
      : store.status === "syncing" ? ["sync", t("rep_syncing")]
        : store.status === "idle" ? ["check", t("rep_synced")]
          : store.status === "offline" ? ["schedule", t("rep_offline")]
            : ["warning", t("rep_sync_error")];
  return (
    <button onClick={() => void sync()} className="chip" aria-live="polite">
      <Icon name={icon} /> {label}
    </button>
  );
}

function Clients({ clients }: { clients: RepClient[] }) {
  const { t, lang } = useI18n();
  const [search, setSearch] = useState("");
  const [debtOnly, setDebtOnly] = useState(false);
  const list = clients.filter((c) => (!debtOnly || c.balance > 0) && matchClient(c, search));
  return (
    <>
      <div className="card mb-4 p-4">
        <div className="text-sm text-muted">{t("rep_total_due")}</div>
        <div className="text-3xl font-medium">{fmtMoney(clients.reduce((s, c) => s + Math.max(0, c.balance), 0), lang)}</div>
      </div>
      <a href="#/vente" className="btn btn-primary mb-4 min-h-12 w-full"><Icon name="shopping_cart" /> {t("rep_new_sale")}</a>
      <div className="mb-3 flex items-center gap-2">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("rep_search_client")} aria-label={t("rep_search_client")} className="input min-h-11 flex-1" />
        <button onClick={() => setDebtOnly(!debtOnly)} aria-pressed={debtOnly} className="chip min-h-11">{t("rep_with_debt")}</button>
      </div>
      <a href="#/nouveau" className="btn btn-tonal mb-3 min-h-11 w-full"><Icon name="add" /> {t("rep_new_client")}</a>
      <ClientList list={list} href={(c) => `#/c/${c.id}`} />
    </>
  );
}

/** Nouvelle vente : choix du client, puis saisie des produits. */
function PickClient({ clients }: { clients: RepClient[] }) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  return (
    <>
      <BackLink href="#/">{t("rep_new_sale")}</BackLink>
      <input autoFocus type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("rep_search_client")} aria-label={t("rep_search_client")} className="input mb-3 min-h-12" />
      <ClientList list={clients.filter((c) => matchClient(c, search))} href={(c) => `#/c/${c.id}/vente`} />
      <a href="#/nouveau" className="btn btn-tonal mt-3 min-h-11 w-full"><Icon name="add" /> {t("rep_new_client")}</a>
    </>
  );
}

function ClientList({ list, href }: { list: RepClient[]; href: (c: RepClient) => string }) {
  const { t, lang } = useI18n();
  return (
    <>
      {list.length === 0 ? (
        <p className="card p-6 text-center text-muted">{t("rep_no_client")}</p>
      ) : (
        <ul className="card divide-y divide-border">
          {list.map((c) => (
            <li key={c.id}>
              <a href={href(c)} className="flex min-h-16 items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.name}</span>
                  {c.phone && <span className="block text-start text-sm text-muted"><bdi dir="ltr">{c.phone}</bdi></span>}
                </span>
                <span className={c.balance > 0 ? "font-medium" : "text-sm text-muted"}>
                  {c.balance > 0 ? fmtMoney(c.balance, lang) : t("rep_settled")}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Account({ store }: { store: RepState }) {
  const { t, lang } = useI18n();
  async function logout() {
    if (await signOut()) location.assign("/login");
    else notify(t("rep_logout_blocked"));
  }
  return (
    <div className="card space-y-4 p-4">
      <div>
        <div className="text-sm text-muted">{t("rep_last_sync")}</div>
        <div>{store.syncedAt ? moveDate(store.syncedAt, lang) : "—"}</div>
      </div>
      <div className="flex items-center gap-2"><LangToggle /><ThemeToggle /></div>
      <InstallButton />
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void sync()} className="btn btn-tonal min-h-11"><Icon name="sync" /> {t("rep_sync_now")}</button>
        <button onClick={logout} className="btn btn-outline min-h-11"><Icon name="logout" className="rtl:rotate-180" /> {t("logout")}</button>
      </div>
    </div>
  );
}
