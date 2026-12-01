import nodemailer, { type SendMailOptions } from "nodemailer";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface MailConfig {
  user: string;
  pass: string;
  fromName: string;
}

/** Configuration Gmail : valeurs saisies dans Paramètres, sinon variables d'environnement. */
export async function getMailConfig(supabase: SupabaseClient): Promise<MailConfig | null> {
  const [{ data: rows }, { data: secret }] = await Promise.all([
    supabase.from("app_settings").select("key, value").in("key", ["gmail_user", "gmail_from_name"]),
    // Échoue silencieusement si la migration n'a pas encore été appliquée.
    supabase.rpc("get_app_secret", { p_key: "gmail_app_password" }),
  ]);
  const map = new Map(((rows as { key: string; value: string | null }[]) ?? []).map((r) => [r.key, r.value?.trim()]));

  const user = map.get("gmail_user") || process.env.GMAIL_USER;
  // Google affiche le mot de passe d'application par groupes de 4 : on retire les espaces.
  const pass = ((secret as string | null) || process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
  if (!user || !pass) return null;
  return {
    user,
    pass,
    fromName: map.get("gmail_from_name") || process.env.GMAIL_FROM_NAME || "Maakoulatcom Distribution",
  };
}

// Délais courts : sans eux, nodemailer attend jusqu'à 2 min (connexion) voire 10 min (socket)
// quand l'hébergeur bloque les ports SMTP sortants — le bouton reste alors bloqué sur « Envoi… ».
const TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 };

/** Gmail en SSL (465) ou STARTTLS (587). */
export function makeTransport(cfg: MailConfig, port: 465 | 587 = 465) {
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port,
    secure: port === 465,
    requireTLS: port === 587,
    auth: { user: cfg.user, pass: cfg.pass },
    ...TIMEOUTS,
  });
}

/** Erreurs de connexion réseau (port bloqué, délai dépassé) — pas les refus d'authentification. */
function isNetworkError(e: unknown) {
  const code = (e as { code?: string }).code ?? "";
  return ["ETIMEDOUT", "ECONNECTION", "ESOCKET", "ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "EDNS"].includes(code);
}

/** Envoie via le port 465, puis réessaie sur 587 si le premier est bloqué par l'hébergeur. */
export async function sendMail(cfg: MailConfig, message: SendMailOptions) {
  try {
    return await makeTransport(cfg, 465).sendMail(message);
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    console.warn("SMTP 465 injoignable, essai sur 587:", (e as Error).message);
    return await makeTransport(cfg, 587).sendMail(message);
  }
}

/** Code d'erreur renvoyé au client : auth_failed | smtp_blocked | send_failed. */
export function mailErrorCode(e: unknown) {
  if ((e as { code?: string }).code === "EAUTH") return "auth_failed";
  if (isNetworkError(e)) return "smtp_blocked";
  return "send_failed";
}

export function fromHeader(cfg: MailConfig) {
  return `"${cfg.fromName.replace(/"/g, "")}" <${cfg.user}>`;
}
