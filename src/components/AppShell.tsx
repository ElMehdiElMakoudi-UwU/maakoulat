"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import LangToggle from "@/components/LangToggle";
import ThemeToggle from "@/components/ThemeToggle";
import Icon, { type IconName } from "@/components/Icon";
import InstallButton from "@/components/InstallButton";
import Feedback from "@/components/Feedback";
import { COMPANY } from "@/lib/company";

type NavItem = { href: string; key: string; icon?: IconName }; // icône au premier niveau seulement
type NavGroup = { key: string; icon: IconName; items: NavItem[] };

const DASHBOARD_ITEM: NavItem = { href: "/", key: "nav_dashboard", icon: "dashboard" };

// Catégories repliables, par domaine métier
const NAV_GROUPS: NavGroup[] = [
  {
    key: "nav_group_sales",
    icon: "receipt_long",
    items: [
      { href: "/ventes", key: "nav_sales" },
      { href: "/tournees", key: "nav_trips" },
      { href: "/caisse-vendeurs", key: "nav_seller_cash" },
      { href: "/journal", key: "nav_history" },
      { href: "/clients", key: "nav_clients" },
      { href: "/vendeurs", key: "nav_reps" },
    ],
  },
  {
    key: "nav_group_purchases",
    icon: "shopping_cart",
    items: [
      { href: "/fournisseurs", key: "nav_suppliers" },
      { href: "/bons-commande", key: "nav_orders" },
      { href: "/demandes-devis", key: "nav_quotes" },
    ],
  },
  {
    key: "nav_group_stock",
    icon: "warehouse",
    items: [
      { href: "/produits", key: "nav_products" },
      { href: "/inventaire", key: "nav_inventory" },
      { href: "/prevision", key: "nav_forecast" },
      { href: "/flotte", key: "nav_fleet" },
    ],
  },
  {
    key: "nav_group_treasury",
    icon: "account_balance_wallet",
    items: [
      { href: "/tresorerie", key: "nav_treasury" },
      { href: "/banque", key: "nav_bank" },
      { href: "/cheques", key: "nav_cheques" },
      { href: "/credits", key: "nav_loans" },
    ],
  },
  {
    key: "nav_group_accounting",
    icon: "calculate",
    items: [
      { href: "/charges", key: "nav_charges" },
      { href: "/paie", key: "nav_payroll" },
      { href: "/tva", key: "nav_tva" },
      { href: "/dossier-comptable", key: "nav_dossier" },
    ],
  },
  {
    key: "nav_group_analysis",
    icon: "monitoring",
    items: [
      { href: "/analyse", key: "nav_analysis" },
      { href: "/analyse-produits", key: "nav_product_analysis" },
      { href: "/rapports", key: "nav_reports" },
      { href: "/rapport-annuel", key: "nav_annual_report" },
    ],
  },
];

const SETTINGS_ITEM: NavItem = { href: "/parametres", key: "nav_settings", icon: "settings" };

function isActivePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}

function activeGroupKey(pathname: string) {
  return NAV_GROUPS.find((g) => g.items.some((i) => isActivePath(pathname, i.href)))?.key ?? null;
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const drawer = useRef<HTMLDialogElement>(null);

  // Ferme le menu mobile quand la page change (évite d'annuler la navigation
  // en démontant le lien pendant le clic).
  useEffect(() => {
    drawer.current?.close();
  }, [pathname]);

  async function logout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.refresh();
    router.push("/login");
  }

  const footer = (
    <div className="mt-2 flex flex-col gap-2 border-t border-border pt-3">
      <InstallButton />
      <NavLink item={SETTINGS_ITEM} active={isActivePath(pathname, SETTINGS_ITEM.href)} />
      <div className="flex items-center gap-1">
        <LangToggle />
        <ThemeToggle className="ms-auto" />
        <button onClick={logout} title={t("logout")} aria-label={t("logout")} className="icon-btn text-muted">
          <Icon name="logout" className="rtl:rotate-180" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      {/* Sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col p-3 md:flex">
        <Brand />
        <NavTree pathname={pathname} />
        {footer}
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar (mobile) */}
        <header className="sticky top-0 z-20 flex items-center gap-2 bg-background px-2 py-1.5 md:hidden">
          <button onClick={() => drawer.current?.showModal()} aria-label={t("menu")} className="icon-btn h-11 w-11 text-xl">
            <Icon name="menu" />
          </button>
          <Brand small />
        </header>

        {/* Un clic sur le voile (le <dialog> lui-même) ou Échap ferme le menu */}
        <dialog
          ref={drawer}
          aria-label={t("menu")}
          onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
          className="drawer md:hidden"
        >
          <div className="drawer-panel">
            <Brand />
            <NavTree pathname={pathname} />
            {footer}
          </div>
        </dialog>

        {/* Le tableau des produits a besoin de toute la largeur de l'écran */}
        <main className={`mx-auto w-full flex-1 p-4 md:p-6 ${["/produits", "/tournees"].includes(pathname) ? "" : "max-w-6xl"}`}>{children}</main>
      </div>
      <Feedback />
    </div>
  );
}

function NavTree({ pathname }: { pathname: string }) {
  const { t } = useI18n();
  // Un seul sous-menu ouvert à la fois ; celui de la page courante s'ouvre automatiquement
  // (Ventes par défaut, pour garder la saisie à un clic du tableau de bord).
  const [openKey, setOpenKey] = useState<string | null>(
    () => activeGroupKey(pathname) ?? "nav_group_sales"
  );

  useEffect(() => {
    const key = activeGroupKey(pathname);
    if (key) setOpenKey(key);
  }, [pathname]);

  return (
    <nav className="mt-4 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
      <NavLink item={DASHBOARD_ITEM} active={isActivePath(pathname, DASHBOARD_ITEM.href)} />

      {NAV_GROUPS.map((group) => {
        const open = openKey === group.key;
        const hasActive = group.items.some((i) => isActivePath(pathname, i.href));
        return (
          <div key={group.key}>
            <button
              type="button"
              onClick={() => setOpenKey(open ? null : group.key)}
              aria-expanded={open}
              className={`nav-item w-full ${hasActive ? "text-link" : ""}`}
            >
              <Icon name={group.icon} />
              <span className="flex-1">{t(group.key)}</span>
              <Icon
                name="chevron_right"
                className={`transition-transform duration-200 ${open ? "rotate-90" : "rtl:rotate-180"}`}
              />
            </button>
            <div className="collapse-y" data-open={open}>
              <div className="flex flex-col gap-0.5">
                {group.items.map((item) => (
                  <NavLink key={item.href} item={item} active={isActivePath(pathname, item.href)} />
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  const { t } = useI18n();
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`nav-item ${item.icon ? "" : "nav-sub"}`}
    >
      {item.icon && <Icon name={item.icon} />}
      {t(item.key)}
    </Link>
  );
}

function Brand({ small = false }: { small?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3 px-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={COMPANY.logoPath}
        alt=""
        className={`shrink-0 rounded-lg bg-white object-contain ${small ? "h-9 w-12" : "h-11 w-14"}`}
      />
      <div className="leading-tight">
        <div className="font-medium">{t("appName")}</div>
        {!small && <div className="text-xs text-muted">{t("tagline")}</div>}
      </div>
    </div>
  );
}
