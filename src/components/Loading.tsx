"use client";

import { useI18n } from "@/lib/i18n";

/** Squelette affiché pendant le chargement d'une page ou d'un tableau. */
export default function Loading() {
  const { t } = useI18n();
  return (
    <div role="status" className="space-y-3 py-2">
      <span className="sr-only">{t("loading")}</span>
      <div className="skeleton h-24" />
      <div className="skeleton h-12" />
      <div className="skeleton h-12 w-11/12" />
      <div className="skeleton h-12 w-4/5" />
    </div>
  );
}
