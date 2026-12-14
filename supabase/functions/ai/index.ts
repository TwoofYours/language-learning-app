// Edge Function "ai": Übersetzen, Themen-Sätze und Gespräche mit Claude erzeugen.
// Modus "lesson": Grammatik-Lektion für den Bereich „Grundlagen“ – einmal erzeugt, dann für alle gespeichert.
// Secrets: ANTHROPIC_API_KEY (Pflicht), ANTHROPIC_MODEL (optional, Standard claude-haiku-5-5),
//          ANTHROPIC_LESSON_MODEL (optional, Standard claude-sonnet-5-5 – Lektionen sollen besonders sorgfältig sein)
import { createClient } from "jsr:@supabase/supabase-js@2";
import { CURRICULUM, topicById } from "./curriculum.js";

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
  if (mode === "lesson") {
    const t = topicById(b.topic_id)!, c = CURRICULUM[t.id.split("-")[0]];
    const levelTopics = c.topics.filter((x: any) => x.level === t.level).map((x: any) => x.title).join("; ");
    return `Schreibe eine Grammatik-Lektion für ein Lehrbuch: ${c.name}, Niveau ${t.level} des Gemeinsamen Europäischen Referenzrahmens.
Thema: "${t.title}".
Richte dich bei Umfang und Tiefe nach ${c.source}: Behandle nur, was dort auf Niveau ${t.level} zu diesem Thema gehört. Was erst später kommt, höchstens als kurzer Ausblick.
Andere Themen dieses Niveaus (nicht hier behandeln): ${levelTopics}.
Sprachvarietät: ${c.variety}.
Die Erklärungen schreibst du auf ${nat} (Muttersprache der Lernenden), klar, freundlich und präzise, wie in einem guten Schulbuch. Beispiele und Übungen auf ${c.name}, mit Wortschatz passend zu ${t.level}.
Alles muss sprachlich korrekt sein; im Zweifel ein einfacheres, eindeutig richtiges Beispiel wählen.
Übungen: eindeutig lösbar. Typ "gap": ein Satz mit genau einer Lücke ___, Lösung ein Wort oder eine kurze Wortgruppe; gleichwertige richtige Lösungen in "accept". Typ "choice": 3 Optionen, genau eine richtig.
Gib zurück:
{"title": "Titel auf ${nat}",
 "summary": "1-2 Sätze: worum es geht und wofür man es braucht",
 "sections": [{"heading": "...", "text": "Erklärung; **fett** erlaubt; Zeilenumbrüche mit \\n", "table": {"head": ["..."], "rows": [["..."]]} oder null}],
 "examples": [{"foreign": "Satz auf ${c.name}", "native": "Übersetzung auf ${nat}", "note": "kurzer Hinweis oder leer"}],
 "pitfalls": ["typischer Fehler und wie man ihn vermeidet"],
 "exercises": [{"type": "gap", "prompt": "Satz auf ${c.name} mit ___", "hint": "Übersetzung oder Hinweis auf ${nat}", "answer": "...", "accept": ["..."], "explanation": "kurz, warum"},
               {"type": "choice", "prompt": "Satz mit ___", "hint": "...", "options": ["...", "...", "..."], "answer": "eine der Optionen", "explanation": "..."}]}
2-4 Abschnitte mit Tabellen, wo sie helfen (z. B. Konjugation). 6-8 Beispiele. 2-4 typische Fehler. 12 Übungen, gemischt, vom Leichten zum Schweren.`;
  }
  throw new Error("unbekannter Modus");
}

// Lektion prüfen, damit nur vollständige, nutzbare Inhalte gespeichert werden.
function validLesson(l: any): string | null {
  if (!l?.title || !Array.isArray(l.sections) || !l.sections.length) return "Erklärung fehlt";
  if (!Array.isArray(l.exercises) || l.exercises.length < 6) return "zu wenige Übungen";
  for (const e of l.exercises) {
    if (!e.prompt || !e.answer) return "Übung unvollständig";
    if (e.type === "choice" && !(Array.isArray(e.options) && e.options.includes(e.answer))) return "Auswahl-Übung ohne richtige Option";
    if (e.type === "gap" && !String(e.prompt).includes("___")) return "Lücken-Übung ohne Lücke";
  }
  return null;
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
    if ((mode === "topic" || mode === "conversation") && !String(body.topic || "").trim()) return json({ error: "Kein Thema" }, 400);

    let admin: any = null;
    if (mode === "lesson") {
      if (!topicById(body.topic_id)) return json({ error: "Unbekanntes Thema" }, 400);
      body.native_lang = String(body.native_lang || "de").slice(0, 8);
      admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: cached } = await admin.from("grammar_lessons").select("content").eq("topic_id", body.topic_id).eq("native_lang", body.native_lang).maybeSingle();
      if (cached) return json({ result: cached.content, cached: true });
    }
    const model = mode === "lesson" ? (Deno.env.get("ANTHROPIC_LESSON_MODEL") || "claude-sonnet-5-5") : (Deno.env.get("ANTHROPIC_MODEL") || "claude-haiku-5-5");

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: mode === "translate" ? 600 : mode === "lesson" ? 8000 : 3000,
        system: SYSTEM,
        messages: [{ role: "user", content: prompt(mode, body) }],
      }),
    });
    const data = await res.json();
    if (!res.ok) return json({ error: data?.error?.message || `Claude-Fehler ${res.status}` }, 502);

    const text: string = data.content?.find((c: any) => c.type === "text")?.text ?? "";
    const start = text.indexOf("{"), end = text.lastIndexOf("}");
    if (start < 0 || end < 0) return json({ error: "Antwort war kein JSON" }, 502);
    const result = JSON.parse(text.slice(start, end + 1));
    if (mode === "lesson") {
      const bad = validLesson(result);
      if (bad) return json({ error: `Lektion unvollständig (${bad}) – bitte nochmal versuchen` }, 502);
      await admin.from("grammar_lessons").upsert({ topic_id: body.topic_id, native_lang: body.native_lang, content: result, model });
    }
    return json({ result, usage: data.usage });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
