"use client";

import { useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import Icon from "@/components/Icon";

type InstallWindow = Window & { installPrompt?: (Event & { prompt: () => Promise<unknown> }) | null };

// iPadOS se présente comme un Mac : l'écran tactile les distingue
const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Installe l'app, ou montre les étapes là où le navigateur ne permet pas de le faire (iPhone, iPad). */
export default function InstallButton() {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [steps, setSteps] = useState<string[]>([]);

  function install() {
    const w = window as InstallWindow;
    if (w.installPrompt) {
      w.installPrompt.prompt();
      w.installPrompt = null; // utilisable une seule fois ; le navigateur en renvoie un si besoin
      return;
    }
    setSteps(isIOS() ? ["install_ios_1", "install_ios_2", "install_ios_3"] : ["install_menu_1", "install_menu_2"]);
    dialog.current?.showModal();
  }

  return (
    <>
      <button type="button" onClick={install} className="nav-item w-full [@media(display-mode:standalone)]:hidden">
        <Icon name="download" />
        {t("install_app")}
      </button>
      <dialog ref={dialog} className="dialog" aria-label={t("install_app")}>
        <form method="dialog">
          <h2 className="text-lg font-medium">{t("install_app")}</h2>
          <ol className="mt-4 list-decimal space-y-2 ps-5">
            {steps.map((s) => <li key={s}>{t(s)}</li>)}
          </ol>
          <div className="mt-6 flex justify-end">
            <button className="btn btn-primary">{t("close")}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
