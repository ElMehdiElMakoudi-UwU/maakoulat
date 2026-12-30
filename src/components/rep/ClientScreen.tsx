"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fmtMoney } from "@/lib/format";
import { round2, whatsappNumber, type RepClient, type RepMove } from "@/lib/rep";
import { addOps } from "@/lib/repStore";
import { confirmDialog, notify } from "@/components/Feedback";
import Icon from "@/components/Icon";
import MoveRow from "@/components/rep/MoveRow";

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="mb-3 flex items-center gap-2">
      <a href={href} aria-label={t("back")} className="icon-btn h-11 w-11 text-xl"><Icon name="arrow_back" className="rtl:rotate-180" /></a>
      <h1 className="min-w-0 flex-1 truncate text-xl font-medium">{children}</h1>
    </div>
  );
}

export default function ClientScreen({ client: c, moves }: { client: RepClient; moves: RepMove[] }) {
  const { t, lang } = useI18n();
  const [form, setForm] = useState<"pay" | "edit" | null>(null);
  const [amount, setAmount] = useState("");
  const [opening, setOpening] = useState("");
  const [phone, setPhone] = useState(c.phone ?? "");
  const [address, setAddress] = useState(c.address ?? "");

  async function collect(e: React.FormEvent) {
    e.preventDefault();
    const v = round2(parseFloat(amount));
    if (!(v > 0)) return;
    if (v > c.balance) return notify(t("rep_too_much"));
    if (!(await confirmDialog(t("rep_collect_confirm").replace("{amount}", fmtMoney(v, lang)).replace("{name}", c.name)))) return;
    try {
      addOps({ type: "payment", client_id: c.id, amount: v });
    } catch { return notify(t("rep_not_saved")); }
    setAmount(""); setForm(null);
    notify(t("rep_payment_saved"));
  }

  async function saveOpening(e: React.FormEvent) {
    e.preventDefault();
    const v = round2(parseFloat(opening));
    if (!(v >= 0)) return;
    if (!(await confirmDialog(t("rep_opening_confirm").replace("{name}", c.name).replace("{amount}", fmtMoney(v, lang))))) return;
    try {
      addOps({ type: "opening", client_id: c.id, amount: v });
    } catch { notify(t("rep_not_saved")); }
  }

  function saveContact(e: React.FormEvent) {
    e.preventDefault();
    try {
      addOps({ type: "contact", client_id: c.id, phone: phone.trim(), address: address.trim() });
      setForm(null);
    } catch { notify(t("rep_not_saved")); }
  }

  const day = (iso: string) => new Date(iso).toLocaleDateString(lang === "ar" ? "ar-MA" : "fr-FR", { day: "2-digit", month: "2-digit" });
  const statement = [
    t("rep_msg_hello").replace("{name}", c.name).replace("{date}", day(new Date().toISOString())).replace("{balance}", fmtMoney(c.balance, lang)),
    ...(moves.length ? ["", t("rep_msg_moves")] : []),
    ...moves.slice(0, 10).map((m) => m.type === "sale"
      ? `${day(m.made_at)} ${t("rep_sale")} ${fmtMoney(m.total, lang)}, ${t("rep_msg_paid")} ${fmtMoney(m.paid, lang)}`
      : `${day(m.made_at)} ${t("rep_payment")} ${fmtMoney(m.paid, lang)}`),
  ].join("\n");

  return (
    <>
      <BackLink href="#/">{c.name}</BackLink>
      <div className="card mb-4 p-4">
        <div className="text-sm text-muted">{c.balance > 0 ? t("rep_owes") : t("rep_settled")}</div>
        <div className="text-3xl font-medium">{fmtMoney(c.balance, lang)}</div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <a href={`#/c/${c.id}/vente`} className="btn btn-primary min-h-12"><Icon name="shopping_cart" /> {t("rep_new_sale")}</a>
          <button onClick={() => setForm(form === "pay" ? null : "pay")} disabled={c.balance <= 0} className="btn btn-tonal min-h-12 disabled:opacity-40"><Icon name="payments" /> {t("rep_collect")}</button>
          <a href={`https://wa.me/${whatsappNumber(c.phone) ?? ""}?text=${encodeURIComponent(statement)}`} target="_blank" rel="noopener noreferrer" className="btn btn-outline min-h-12"><Icon name="chat" /> {t("rep_statement")}</a>
          {c.phone
            ? <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="btn btn-outline min-h-12"><Icon name="call" /> {t("rep_call")}</a>
            : <button onClick={() => setForm("edit")} className="btn btn-outline min-h-12"><Icon name="add" /> {t("phone")}</button>}
        </div>
        {form === "pay" && (
          <form onSubmit={collect} className="mt-4 flex items-end gap-2">
            <label className="flex-1 text-sm">{t("rep_amount")}
              <input autoFocus required type="number" inputMode="decimal" step="any" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} className="input mt-1 min-h-12 text-lg" />
            </label>
            <button className="btn btn-primary min-h-12">{t("save")}</button>
          </form>
        )}
      </div>

      {!c.has_opening && (
        <form onSubmit={saveOpening} className="card mb-4 p-4">
          <label className="block font-medium" htmlFor="opening">{t("rep_opening")}</label>
          <p className="mb-2 text-sm text-muted">{t("rep_opening_hint")}</p>
          <div className="flex gap-2">
            <input id="opening" required type="number" inputMode="decimal" step="any" min={0} value={opening} onChange={(e) => setOpening(e.target.value)} className="input min-h-12 flex-1" />
            <button className="btn btn-tonal min-h-12">{t("save")}</button>
          </div>
        </form>
      )}

      {form === "edit" ? (
        <form onSubmit={saveContact} className="card mb-4 space-y-2 p-4">
          <input type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("phone")} aria-label={t("phone")} className="input min-h-12" />
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t("address")} aria-label={t("address")} className="input min-h-12" />
          <div className="flex gap-2">
            <button className="btn btn-primary min-h-11">{t("save")}</button>
            <button type="button" onClick={() => setForm(null)} className="btn btn-text min-h-11">{t("cancel")}</button>
          </div>
        </form>
      ) : (
        <div className="mb-4 flex items-center gap-2 px-1 text-sm text-muted">
          <span className="flex-1"><bdi dir="ltr">{c.phone}</bdi>{c.phone && c.address && " · "}{c.address}</span>
          <button onClick={() => setForm("edit")} className="btn btn-text btn-sm"><Icon name="edit" /> {t("edit")}</button>
        </div>
      )}

      <h2 className="mb-2 px-1 text-sm font-medium text-muted">{t("rep_moves")}</h2>
      {moves.length === 0 ? <p className="card p-6 text-center text-muted">{t("rep_no_moves")}</p>
        : <ul className="card divide-y divide-border">{moves.map((m) => <MoveRow key={m.id} move={m} />)}</ul>}
    </>
  );
}

export function NewClient() {
  const { t } = useI18n();
  const [f, setF] = useState({ name: "", phone: "", address: "", opening: "" });

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return;
    const client_id = crypto.randomUUID();
    try {
      addOps(
        { type: "client", client_id, name: f.name.trim(), phone: f.phone.trim(), address: f.address.trim() },
        { type: "opening", client_id, amount: Math.max(0, round2(parseFloat(f.opening) || 0)) },
      );
    } catch { return notify(t("rep_not_saved")); }
    location.replace(`#/c/${client_id}`);
  }

  return (
    <>
      <BackLink href="#/">{t("rep_new_client")}</BackLink>
      <form onSubmit={save} className="card space-y-3 p-4">
        <label className="block text-sm">{t("rep_name")}
          <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="input mt-1 min-h-12" />
        </label>
        <label className="block text-sm">{t("phone")}
          <input type="tel" dir="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className="input mt-1 min-h-12" />
        </label>
        <label className="block text-sm">{t("address")}
          <input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} className="input mt-1 min-h-12" />
        </label>
        <label className="block text-sm">{t("rep_opening")}
          <input type="number" inputMode="decimal" step="any" min={0} value={f.opening} placeholder="0" onChange={(e) => setF({ ...f, opening: e.target.value })} className="input mt-1 min-h-12" />
          <span className="mt-1 block text-muted">{t("rep_opening_hint")}</span>
        </label>
        <button className="btn btn-primary min-h-12 w-full">{t("save")}</button>
      </form>
    </>
  );
}
