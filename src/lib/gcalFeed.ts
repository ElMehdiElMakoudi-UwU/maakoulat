import ICAL from "ical.js";
import type { CalendarEvent } from "./chequeCalendar";

// Lecture de l'« adresse secrète au format iCal » de Google Agenda (côté serveur).

/** Seules les adresses iCal de Google sont acceptées : le serveur ne doit pas pouvoir être envoyé ailleurs. */
export const isGoogleIcsUrl = (url: string) =>
  /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#\s]+\/(private-\w+|public)\/basic\.ics$/.test(url);

const casaFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca", dateStyle: "short" });
/** Jour au Maroc, quel que soit le fuseau du serveur (YYYY-MM-DD) */
export const casaDate = (d: Date) => casaFormat.format(d);

const dayOf = (t: ICAL.Time) => (t.isDate ? t.toString() : casaDate(t.toJSDate()));

/** Événements entre deux dates incluses, répétitions dépliées. */
export function parseIcs(ics: string, from: string, to: string): CalendarEvent[] {
  const root = new ICAL.Component(ICAL.parse(ics));
  for (const tz of root.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);

  const out: CalendarEvent[] = [];
  const add = (e: ICAL.Event, start: ICAL.Time, key: string) => {
    if (e.component.getFirstPropertyValue("status") === "CANCELLED") return;
    const date = dayOf(start);
    if (date >= from && date <= to) out.push({ key, date, title: e.summary?.trim() ?? "" });
  };

  const byUid = Map.groupBy(root.getAllSubcomponents("vevent").map((c) => new ICAL.Event(c)), (e) => e.uid);
  for (const [uid, group] of byUid) {
    const exceptions = group.filter((e) => e.isRecurrenceException());
    // Une occurrence modifiée garde la clé de sa date d'origine, même déplacée hors de la répétition
    for (const e of exceptions) add(e, e.startDate, `${uid}|${dayOf(e.recurrenceId)}`);
    const changed = new Set(exceptions.map((e) => dayOf(e.recurrenceId)));

    for (const e of group) {
      if (e.isRecurrenceException()) continue;
      if (!e.isRecurring()) {
        add(e, e.startDate, uid);
        continue;
      }
      const it = e.iterator();
      for (let t = it.next(); t && dayOf(t) <= to; t = it.next()) {
        if (!changed.has(dayOf(t))) add(e, t, `${uid}|${dayOf(t)}`);
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchIcs(url: string): Promise<string> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const text = res.ok ? await res.text() : "";
  // Une page d'erreur prise pour un agenda vide ferait passer tous les chèques pour supprimés
  if (!text.startsWith("BEGIN:VCALENDAR")) throw new Error(`Google Agenda : réponse ${res.status} inattendue`);
  return text;
}
