/**
 * Zentrale Lehrerliste (I-09): Kürzel ↔ Lehrkraft für alle Apps des Weblehrerzimmers.
 *
 * Das Portal stellt die Liste über eine interne Schnittstelle bereit (nur im Docker-Netz, von außen gesperrt).
 * Diese Funktionen fragen sie ab. NUR AUF DEM SERVER verwenden (Server Actions, Route Handler, Server-Komponenten):
 * das Token darf nie in den Browser.
 *
 *   import { lehrkraftZuEmail, lehrkraftZuKuerzel, alleLehrkraefte } from "rsg-shared/lehrerliste";
 *   const l = await lehrkraftZuEmail(session.user.email);   // { kuerzel, nachname, vorname, email } | null
 *
 * Umgebung:
 *   LEHRERLISTE_TOKEN  gleicher Wert wie im Portal (mindestens 32 Zeichen). Fehlt er, ist die Liste „nicht eingerichtet“.
 *   LEHRERLISTE_URL    optional, Standard http://webapps-portal:3000/api/intern/lehrer
 *
 * Ergebnis:
 *   Lehrkraft     gefunden
 *   null          nicht in der Liste
 *   wirft LehrerlisteNichtVerfuegbar   nicht eingerichtet, Portal nicht erreichbar oder Antwort ungültig.
 *                 Apps fangen das ab und machen weiter wie ohne zentrale Liste (z.B. Kürzel selbst eingeben lassen).
 *
 * Antworten werden 5 Minuten im Speicher gehalten. Keine Abhängigkeiten.
 */

type Env = Record<string, string | undefined>;

export type Lehrkraft = { kuerzel: string; nachname: string; vorname: string; email: string };

export class LehrerlisteNichtVerfuegbar extends Error {
  constructor(public readonly grund: "nicht_eingerichtet" | "nicht_erreichbar" | "ungueltig") {
    super(`Zentrale Lehrerliste nicht verfügbar (${grund})`);
    this.name = "LehrerlisteNichtVerfuegbar";
  }
}

const STANDARD_URL = "http://webapps-portal:3000/api/intern/lehrer";
const TTL_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 3000;
const KUERZEL_RE = /^[A-ZÄÖÜ]{2,4}$/;

function istLehrkraft(x: unknown): x is Lehrkraft {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return typeof o.kuerzel === "string" && KUERZEL_RE.test(o.kuerzel) &&
    typeof o.nachname === "string" && typeof o.vorname === "string" &&
    typeof o.email === "string" && o.email.includes("@");
}

type Fetch = typeof fetch;
const cache = new Map<string, { bis: number; wert: unknown }>();

/** Nur für Tests: Zwischenspeicher leeren */
export function _cacheLeeren() {
  cache.clear();
}

async function abfrage(query: string, env: Env, f: Fetch): Promise<unknown> {
  const token = env.LEHRERLISTE_TOKEN?.trim() ?? "";
  if (token.length < 32) throw new LehrerlisteNichtVerfuegbar("nicht_eingerichtet");
  const url = (env.LEHRERLISTE_URL?.trim() || STANDARD_URL) + query;
  const hit = cache.get(url);
  if (hit && hit.bis > Date.now()) return hit.wert;
  let res: Response;
  try {
    res = await f(url, { headers: { authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new LehrerlisteNichtVerfuegbar("nicht_erreichbar");
  }
  if (res.status === 404 || res.status === 401) throw new LehrerlisteNichtVerfuegbar("nicht_eingerichtet");
  if (!res.ok) throw new LehrerlisteNichtVerfuegbar("nicht_erreichbar");
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new LehrerlisteNichtVerfuegbar("ungueltig");
  }
  cache.set(url, { bis: Date.now() + TTL_MS, wert: body });
  return body;
}

function einzeln(body: unknown): Lehrkraft | null {
  const l = (body as { lehrkraft?: unknown } | null)?.lehrkraft;
  if (l === null) return null;
  if (!istLehrkraft(l)) throw new LehrerlisteNichtVerfuegbar("ungueltig");
  return l;
}

/** Lehrkraft zur E-Mail (Groß-/Kleinschreibung egal) oder null. Ungültige Eingaben ergeben null ohne Abfrage. */
export async function lehrkraftZuEmail(email: unknown, env: Env = process.env, f: Fetch = fetch): Promise<Lehrkraft | null> {
  if (typeof email !== "string") return null;
  const e = email.trim().toLowerCase();
  if (!e || e.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(e)) return null;
  return einzeln(await abfrage(`?email=${encodeURIComponent(e)}`, env, f));
}

/** Lehrkraft zum Kürzel (2–4 Buchstaben, Groß-/Kleinschreibung egal) oder null. */
export async function lehrkraftZuKuerzel(kuerzel: unknown, env: Env = process.env, f: Fetch = fetch): Promise<Lehrkraft | null> {
  if (typeof kuerzel !== "string") return null;
  const k = kuerzel.trim().toUpperCase();
  if (!KUERZEL_RE.test(k)) return null;
  return einzeln(await abfrage(`?kuerzel=${encodeURIComponent(k)}`, env, f));
}

/** Alle Lehrkräfte, sortiert nach Kürzel. */
export async function alleLehrkraefte(env: Env = process.env, f: Fetch = fetch): Promise<Lehrkraft[]> {
  const body = (await abfrage("", env, f)) as { lehrkraefte?: unknown } | null;
  const liste = body?.lehrkraefte;
  if (!Array.isArray(liste) || !liste.every(istLehrkraft)) throw new LehrerlisteNichtVerfuegbar("ungueltig");
  return liste;
}

/** Bequem für die Prüfung „ist dieses Kürzel bekannt?“ (z.B. Plansammlung): Menge aller Kürzel. */
export async function bekannteKuerzel(env: Env = process.env, f: Fetch = fetch): Promise<Set<string>> {
  return new Set((await alleLehrkraefte(env, f)).map((l) => l.kuerzel));
}
