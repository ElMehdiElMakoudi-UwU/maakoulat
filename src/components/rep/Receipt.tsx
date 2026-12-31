"use client";

import { useEffect, useMemo, useState } from "react";
import { COMPANY } from "@/lib/company";
import { useI18n } from "@/lib/i18n";
import { receiptData, receiptImage, receiptText } from "@/lib/receipt";
import { whatsappNumber, type RepClient, type RepMove } from "@/lib/rep";
import Icon from "@/components/Icon";
import { BackLink } from "@/components/rep/ClientScreen";

/** Reçu d'une vente : message WhatsApp au client, ou image à partager. */
export default function Receipt({ sale, client, seller }: { sale: RepMove; client: RepClient; seller: string }) {
  const { t, lang } = useI18n();
  const r = useMemo(() => receiptData(sale, client, seller, COMPANY, t, lang), [sale, client, seller, t, lang]);
  const [image, setImage] = useState<File | null>(null);

  // Prête avant l'appui : le partage doit partir directement du geste de l'utilisateur.
  useEffect(() => {
    let live = true;
    receiptImage(r, COMPANY.logoPath, lang === "ar")
      .then((f) => { if (live && navigator.canShare?.({ files: [f] })) setImage(f); })
      .catch((e) => console.error("[receipt]", e));
    return () => { live = false; };
  }, [r, lang]);

  return (
    <>
      <BackLink href={`#/c/${client.id}`}>{t("rep_receipt")}</BackLink>
      <div className="mb-4 grid gap-2">
        <a href={`https://wa.me/${whatsappNumber(client.phone) ?? ""}?text=${encodeURIComponent(receiptText(r))}`} target="_blank" rel="noopener noreferrer"
          className="btn btn-primary min-h-12"><Icon name="chat" /> {t("rep_receipt_send")}</a>
        {image && (
          <button onClick={() => void navigator.share({ files: [image] }).catch(() => {})} className="btn btn-outline min-h-12"><Icon name="send" /> {t("rep_receipt_image")}</button>
        )}
      </div>
      <div className="card mb-4 p-4">
        <div className="mb-3 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={COMPANY.logoPath} alt="" className="mx-auto mb-1 h-16 rounded-lg bg-white object-contain" />
          <div className="font-medium">{r.company}</div>
          <div className="text-sm text-muted"><bdi dir="ltr">{r.tel}</bdi></div>
        </div>
        {r.head.map((h) => <div key={h} className="text-sm">{h}</div>)}
        <ul className="my-3 divide-y divide-border border-y border-border">
          {r.items.map((i, k) => (
            <li key={k} className="py-2">
              <bdi className="font-medium">{i.name}</bdi>
              <div className="flex justify-between gap-3"><span className="text-sm text-muted">{i.detail}</span><span>{i.amount}</span></div>
            </li>
          ))}
        </ul>
        <dl>
          {r.totals.map(([k, v], i) => (
            <div key={k} className={`flex items-baseline justify-between gap-3 py-1 ${i === 0 ? "text-lg font-medium" : ""}`}><dt className={i === 0 ? "" : "text-muted"}>{k}</dt><dd className="shrink-0 font-medium">{v}</dd></div>
          ))}
        </dl>
      </div>
      <a href="#/vente" className="btn btn-tonal min-h-12 w-full"><Icon name="add" /> {t("rep_new_sale")}</a>
    </>
  );
}
