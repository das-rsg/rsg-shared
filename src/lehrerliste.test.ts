import { beforeEach, describe, expect, it, vi } from "vitest";
import { _cacheLeeren, alleLehrkraefte, bekannteKuerzel, lehrkraftZuEmail, lehrkraftZuKuerzel, LehrerlisteNichtVerfuegbar } from "./lehrerliste";

// Nur Fantasiedaten
const ANNA = { kuerzel: "ABC", nachname: "Ahorn", vorname: "Anna", email: "anna.ahorn@schule.example" };
const ENV = { LEHRERLISTE_TOKEN: "t".repeat(40), LEHRERLISTE_URL: "http://portal.test/api/intern/lehrer" };

const antwort = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => _cacheLeeren());

describe("rsg-shared/lehrerliste", () => {
  it("fragt nach E-Mail mit Bearer-Token und normalisierter E-Mail", async () => {
    const f = antwort({ lehrkraft: ANNA });
    expect(await lehrkraftZuEmail(" Anna.Ahorn@Schule.example ", ENV, f)).toEqual(ANNA);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://portal.test/api/intern/lehrer?email=anna.ahorn%40schule.example");
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${ENV.LEHRERLISTE_TOKEN}`);
  });

  it("liefert null, wenn die Lehrkraft nicht in der Liste steht", async () => {
    expect(await lehrkraftZuKuerzel("xyz", ENV, antwort({ lehrkraft: null }))).toBeNull();
  });

  it("fragt bei ungültigen Eingaben gar nicht erst", async () => {
    const f = antwort({ lehrkraft: ANNA });
    expect(await lehrkraftZuEmail({ not: "" }, ENV, f)).toBeNull();
    expect(await lehrkraftZuEmail(undefined, ENV, f)).toBeNull();
    expect(await lehrkraftZuKuerzel("A/B", ENV, f)).toBeNull();
    expect(await lehrkraftZuKuerzel(["ABC"], ENV, f)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("hält Antworten im Zwischenspeicher", async () => {
    const f = antwort({ lehrkraft: ANNA });
    await lehrkraftZuKuerzel("ABC", ENV, f);
    await lehrkraftZuKuerzel("abc", ENV, f);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("alle und bekannte Kürzel", async () => {
    const f = antwort({ lehrkraefte: [ANNA, { ...ANNA, kuerzel: "BÖR", email: "b@schule.example" }], anzahl: 2, verworfen: 0 });
    expect(await alleLehrkraefte(ENV, f)).toHaveLength(2);
    expect([...(await bekannteKuerzel(ENV, f))]).toEqual(["ABC", "BÖR"]);
  });

  it("wirft LehrerlisteNichtVerfuegbar: ohne Token, bei 401/404, ohne Verbindung, bei kaputter Antwort", async () => {
    await expect(lehrkraftZuKuerzel("ABC", {}, antwort({}))).rejects.toMatchObject({ grund: "nicht_eingerichtet" });
    await expect(lehrkraftZuKuerzel("ABC", ENV, antwort({ error: "x" }, 401))).rejects.toMatchObject({ grund: "nicht_eingerichtet" });
    _cacheLeeren();
    await expect(lehrkraftZuKuerzel("ABC", ENV, vi.fn(async () => { throw new Error("ECONNREFUSED"); }))).rejects.toMatchObject({ grund: "nicht_erreichbar" });
    await expect(lehrkraftZuKuerzel("ABC", ENV, antwort({ lehrkraft: { kuerzel: "<script>" } }))).rejects.toBeInstanceOf(LehrerlisteNichtVerfuegbar);
    _cacheLeeren();
    await expect(alleLehrkraefte(ENV, antwort({ lehrkraefte: "nein" }))).rejects.toMatchObject({ grund: "ungueltig" });
  });
});
