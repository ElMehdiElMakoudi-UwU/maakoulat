import { NextResponse } from "next/server";
import { createOwnerClient } from "@/lib/supabase/server";
import { casaDate, fetchIcs, isGoogleIcsUrl, parseIcs } from "@/lib/gcalFeed";
import { GCAL_SETTINGS_KEY, type GcalSettings } from "@/lib/chequeCalendar";
import { addDays } from "@/lib/supplierDues";

export const runtime = "nodejs";

const SECRET = { p_key: "gcal_ics_url" };
type Db = NonNullable<Awaited<ReturnType<typeof createOwnerClient>>>;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

async function readSettings(supabase: Db): Promise<GcalSettings> {
  const { data, error } = await supabase.from("app_settings").select("value").eq("key", GCAL_SETTINGS_KEY).maybeSingle();
  if (error) throw error;
  return { since: casaDate(new Date()), labels: {}, ...JSON.parse(data?.value ?? "{}") };
}

/** Événements de l'agenda, de 60 jours en arrière à un an en avant. */
export async function GET() {
  const supabase = await createOwnerClient();
  if (!supabase) return fail("unauthorized", 401);

  const { data: url, error } = await supabase.rpc("get_app_secret", SECRET);
  if (error) return fail(error.message === "invalid key" ? "not_migrated" : "server_error", 503);
  if (!url) return NextResponse.json({ connected: false });

  try {
    const today = casaDate(new Date());
    const [settings, ics] = await Promise.all([readSettings(supabase), fetchIcs(url as string)]);
    return NextResponse.json({ connected: true, settings, events: parseIcs(ics, addDays(today, -60), addDays(today, 365)) });
  } catch (e) {
    console.error("google-calendar error:", (e as Error).message);
    return fail("feed_failed", 502);
  }
}

/** Connecte l'agenda ({ url }) après l'avoir lu une fois, ou le déconnecte (url vide). */
export async function POST(request: Request) {
  const supabase = await createOwnerClient();
  if (!supabase) return fail("unauthorized", 401);

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  if (typeof body?.url !== "string") return fail("bad_url", 400);
  const url = body.url.trim();

  if (url) {
    if (!isGoogleIcsUrl(url)) return fail("bad_url", 400);
    try {
      parseIcs(await fetchIcs(url), "", "");
      const value = JSON.stringify({ ...(await readSettings(supabase)), since: casaDate(new Date()) });
      const { error } = await supabase.from("app_settings").upsert({ key: GCAL_SETTINGS_KEY, value }, { onConflict: "key" });
      if (error) throw error;
    } catch (e) {
      console.error("google-calendar connect error:", (e as Error).message);
      return fail("feed_failed", 502);
    }
  }
  const { error } = await supabase.rpc("set_app_secret", { ...SECRET, p_value: url });
  if (error) return fail(error.message === "invalid key" ? "not_migrated" : "server_error", 503);
  return NextResponse.json({ ok: true });
}
