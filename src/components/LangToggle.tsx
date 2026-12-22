"use client";

import { useI18n } from "@/lib/i18n";

export default function LangToggle({ className = "" }: { className?: string }) {
  const { lang, setLang } = useI18n();
  return (
    <div className={`segmented ${className}`}>
      <button
        onClick={() => setLang("fr")}
        aria-pressed={lang === "fr"}
        className="segment"
      >
        FR
      </button>
      <button
        onClick={() => setLang("ar")}
        aria-pressed={lang === "ar"}
        className="segment"
      >
        ع
      </button>
    </div>
  );
}
