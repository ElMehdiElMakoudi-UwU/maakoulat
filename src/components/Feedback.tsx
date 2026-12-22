"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import Icon from "@/components/Icon";

type Ask = { message: string; resolve: (ok: boolean) => void };
type Host = { ask: (a: Ask) => void; notify: (message: string) => void };
let host: Host | null = null;

/** Remplace window.confirm : `if (!(await confirmDialog("…"))) return;` */
export function confirmDialog(message: string): Promise<boolean> {
  return new Promise((resolve) => (host ? host.ask({ message, resolve }) : resolve(window.confirm(message))));
}

/** Remplace window.alert par un message en bas de l'écran. */
export function notify(message: string | undefined) {
  if (!message) return;
  if (host) host.notify(message);
  else window.alert(message);
}

/** À monter une seule fois (AppShell). */
export default function Feedback() {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [snack, setSnack] = useState<{ id: number; message: string } | null>(null);

  useEffect(() => {
    let id = 0;
    host = { ask: setAsk, notify: (message) => setSnack({ id: ++id, message }) };
    return () => {
      host = null;
    };
  }, []);

  useEffect(() => {
    if (!ask || !dialog.current) return;
    dialog.current.returnValue = ""; // sinon Échap renverrait la réponse précédente
    dialog.current.showModal();
  }, [ask]);

  useEffect(() => {
    if (!snack) return;
    const timer = setTimeout(() => setSnack(null), 8000);
    return () => clearTimeout(timer);
  }, [snack]);

  // Échap, « Annuler » et « Confirmer » passent tous par l'évènement close du <dialog>
  function onClose() {
    ask?.resolve(dialog.current?.returnValue === "ok");
    setAsk(null);
  }

  return (
    <>
      <dialog ref={dialog} onClose={onClose} className="dialog" aria-labelledby="confirm-message">
        <form method="dialog">
          <p id="confirm-message" className="whitespace-pre-line">{ask?.message}</p>
          <div className="mt-6 flex justify-end gap-2">
            <button value="cancel" className="btn btn-text">{t("cancel")}</button>
            <button value="ok" className="btn btn-primary">{t("confirm")}</button>
          </div>
        </form>
      </dialog>
      <div role="alert" className="no-print">
        {snack && (
          <div key={snack.id} className="snackbar">
            <span className="flex-1 whitespace-pre-line">{snack.message}</span>
            <button onClick={() => setSnack(null)} aria-label={t("close")} className="icon-btn">
              <Icon name="close" />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
