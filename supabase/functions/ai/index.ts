// Edge Function "ai": Übersetzen, Themen-Sätze und Gespräche mit Claude erzeugen.
// Secrets: ANTHROPIC_API_KEY (Pflicht), ANTHROPIC_MODEL (optional, Standard claude-haiku-5-5)
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const LANG: Record<string, string> = {
  de: "Deutsch", es: "Spanisch", pl: "Polnisch", cs: "Tschechisch", hr: "Kroatisch",
  en: "Englisch", fr: "Französisch", it: "Italienisch", pt: "Portugiesisch",
};

const SYSTEM = `Du bist ein erfahrener Sprachlehrer. Du lieferst natürliche, idiomatische Sätze,
so wie Muttersprachler sie im Alltag wirklich sagen – keine wörtlichen Übersetzungen.
Antworte ausschließlich mit gültigem JSON ohne Markdown-Codeblock.`;

function prompt(mode: string, b: any): string {
  // Die App schickt die Sprachnamen mit; so funktioniert jede Sprache, nicht nur die in LANG.
  const nat = String(b.native_name || LANG[b.native_lang] || b.native_lang).slice(0, 40);
  const fgn = String(b.foreign_name || LANG[b.foreign_lang] || b.foreign_lang).slice(0, 40);
  if (mode === "translate") {
    return `Muttersprache: ${nat}. Zielsprache: ${fgn}.
Satz in ${nat}: "${b.text}"
Gib zurück: {"foreign_text": natürliche Übersetzung in ${fgn},
"native_text": der Ausgangssatz, nur Tippfehler korrigiert,
"explanation": 1-2 kurze Sätze auf ${nat} zu Verwendung, Register oder Besonderheiten (leer, wenn nichts Wichtiges),
"category": kurzes Thema auf ${nat} (z. B. "Restaurant"),
"sentence_type": "Frage" | "Aussage" | "Aufforderung" | "Ausruf"}`;
  }
  if (mode === "topic") {
    const n = Math.min(Math.max(Number(b.count) || 8, 1), 20);
    return `Erzeuge ${n} nützliche, alltagsnahe Sätze zum Thema "${b.topic}" für Lernende von ${fgn} mit Muttersprache ${nat}.
Niveau: ${b.level || "A2-B1"}. ${b.subtopic ? `Unterthema: ${b.subtopic}.` : ""}
Gib zurück: {"sentences": [{"native_text": "...", "foreign_text": "...", "explanation": "kurz auf ${nat} oder leer", "sentence_type": "Frage|Aussage|Aufforderung|Ausruf"}]}`;
  }
  if (mode === "conversation") {
    const n = Math.min(Math.max(Number(b.count) || 8, 2), 20);
    return `Schreibe ein realistisches Gespräch mit ${n} Beiträgen in ${fgn} zur Situation "${b.topic}", für Lernende mit Muttersprache ${nat}.
Niveau: ${b.level || "A2-B1"}. Zwei Sprecher, abwechselnd, kurze natürliche Beiträge.
${b.seed_native ? `Das Gespräch dreht sich um genau diesen Satz und enthält ihn unverändert als einen Beitrag:
${nat}: "${String(b.seed_native).slice(0, 300)}" / ${fgn}: "${String(b.seed_foreign || "").slice(0, 300)}"
Der Satz steht als 1. oder spätestens 2. Beitrag. Davor höchstens ein kurzer Einstieg (z. B. eine Begrüßung), nichts weiter erfinden.
Alle folgenden Beiträge sind die natürliche Fortsetzung: die Antwort darauf, Rückfragen und wie es weitergeht.
Markiere diesen einen Beitrag mit "is_seed": true.
` : ""}Gib zurück: {"title": "kurzer Titel auf ${nat}", "turns": [{"speaker": "A" oder "B", "native_text": "...", "foreign_text": "...", "explanation": "kurz auf ${nat} oder leer"${b.seed_native ? ', "is_seed": false' : ""}}]}`;
  }
  throw new Error("unbekannter Modus");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return json({ error: "Nicht angemeldet" }, 401);

    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) return json({ error: "ANTHROPIC_API_KEY ist in Supabase noch nicht hinterlegt" }, 500);

    const body = await req.json();
    const mode = String(body.mode || "translate");
    if (mode === "translate" && !String(body.text || "").trim()) return json({ error: "Kein Text" }, 400);
    if (mode !== "translate" && !String(body.topic || "").trim()) return json({ error: "Kein Thema" }, 400);

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: Deno.env.get("ANTHROPIC_MODEL") || "claude-haiku-5-5",
        max_tokens: mode === "translate" ? 600 : 3000,
        system: SYSTEM,
        messages: [{ role: "user", content: prompt(mode, body) }],
      }),
    });
    const data = await res.json();
    if (!res.ok) return json({ error: data?.error?.message || `Claude-Fehler ${res.status}` }, 502);

    const text: string = data.content?.find((c: any) => c.type === "text")?.text ?? "";
    const start = text.indexOf("{"), end = text.lastIndexOf("}");
    if (start < 0 || end < 0) return json({ error: "Antwort war kein JSON" }, 502);
    return json({ result: JSON.parse(text.slice(start, end + 1)), usage: data.usage });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
