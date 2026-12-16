// Edge Function "ai": Übersetzen, Themen-Sätze und Gespräche mit Claude erzeugen.
// Modus "lesson": Grammatik-Lektion für den Bereich „Grundlagen“ – einmal erzeugt, dann für alle gespeichert.
// Secrets: ANTHROPIC_API_KEY (Pflicht), ANTHROPIC_MODEL (optional, Standard claude-haiku-5-5),
//          ANTHROPIC_LESSON_MODEL (optional, Standard claude-sonnet-5-5 – schreibt Lektionen und liest sie ein zweites Mal gegen)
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
2-4 Abschnitte mit Tabellen, wo sie helfen (z. B. Konjugation). 6-8 Beispiele. 2-4 typische Fehler. 12 Übungen, gemischt, vom Leichten zum Schweren.
Zusätzlich das Feld "spoken": eine Sprechfassung zum Vorlesen der Lektion (ohne Übungen), höchstens etwa 2500 Zeichen.
Tabellen und Aufzählungen darin in natürliche, gut hörbare Sätze umwandeln; keine Markdown-Zeichen, keine Klammern mit Abkürzungen.
Aufgeteilt in Abschnitte, die jeweils nur eine Sprache enthalten: [{"lang": "${b.native_lang}", "text": "Erklärung auf ${nat}"}, {"lang": "${t.id.split("-")[0]}", "text": "Beispielwort oder -satz auf ${c.name}"}, ...].
Jedes ${c.name}e Wort und jeder ${c.name}e Satz steht in einem eigenen Abschnitt mit lang "${t.id.split("-")[0]}", damit es in richtiger Aussprache vorgelesen wird.`;
  }
  throw new Error("unbekannter Modus");
}

// Korrekturdurchgang: Sonnet liest die fertige Lektion wie eine Lektorin gegen und gibt sie verbessert zurück.
function reviewPrompt(t: any, lesson: any, nat: string): string {
  const c = CURRICULUM[t.id.split("-")[0]];
  return `Du bist eine erfahrene Lektorin für Sprachlehrbücher: ${c.name}, Niveau ${t.level} des Gemeinsamen Europäischen Referenzrahmens, Maßstab ${c.source}.
Thema der Lektion: "${t.title}". Erklärungen sind auf ${nat}, Beispiele und Übungen auf ${c.name}. Sprachvarietät: ${c.variety}.
Prüfe die Lektion gründlich und verbessere sie:
1. Sachliche und sprachliche Fehler in Erklärungen, Tabellen, Beispielen und Übungen (auch Akzente und Rechtschreibung).
2. Fehlende Grundregeln, die zu diesem Thema auf diesem Niveau in jedes gute Lehrbuch gehören – ergänzen.
3. Schiefe, missverständliche oder holprige Sätze auf ${nat} – klar und natürlich umformulieren.
4. Übungen: Jede muss genau eine eindeutige Lösung haben. Fehlende gleichwertige Lösungen in "accept" ergänzen. Bei "choice" genau eine richtige Option, und "answer" muss wörtlich einer Option entsprechen. Lücken immer als ___.
5. Nichts behandeln, was nicht zu Thema und Niveau gehört; Späteres höchstens als kurzer Ausblick.
Behalte den Aufbau sowie Anzahl und Reihenfolge der Übungen bei; eine fehlerhafte Übung ersetzt du an derselben Stelle.
Ist das Feld "spoken" (Sprechfassung) vorhanden, prüfe es ebenso und halte es passend zur korrigierten Lektion; jeder Abschnitt enthält nur eine Sprache.
Achte auf gültiges JSON: Anführungszeichen innerhalb von Texten als „…“ oder mit Backslash maskieren.
Gib die vollständige, korrigierte Lektion im selben JSON-Format zurück und ergänze das Feld "review_notes": ["kurz, was geändert wurde"] (leer, wenn nichts zu ändern war).
Lektion:
${JSON.stringify(lesson)}`;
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
  if (l.spoken !== undefined && !(Array.isArray(l.spoken) && l.spoken.every((x: any) => x?.lang && x?.text))) delete l.spoken;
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
    // Hintergrund-Aufträge aus der Datenbank (Lektionen vorab schreiben/korrigieren) melden sich mit einem geheimen Schlüssel.
    let admin: any = null, isJob = false;
    const jobToken = req.headers.get("x-job-token");
    if (!user && jobToken) {
      admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: cfg } = await admin.from("app_config").select("value").eq("key", "job_token").maybeSingle();
      isJob = !!cfg?.value && cfg.value === jobToken;
    }
    if (!user && !isJob) return json({ error: "Nicht angemeldet" }, 401);
    // Nur freigeschaltete Adressen (Tabelle allowed_emails) dürfen KI-Kosten verursachen.
    if (user) {
      const { data: ok } = await sb.rpc("is_allowed");
      if (!ok) return json({ error: "Kein Zugang – diese E-Mail-Adresse ist nicht freigeschaltet." }, 403);
    }

    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) return json({ error: "ANTHROPIC_API_KEY ist in Supabase noch nicht hinterlegt" }, 500);

    const body = await req.json();
    const mode = String(body.mode || "translate");
    if (mode === "translate" && !String(body.text || "").trim()) return json({ error: "Kein Text" }, 400);
    if ((mode === "topic" || mode === "conversation") && !String(body.topic || "").trim()) return json({ error: "Kein Thema" }, 400);

    if (isJob && mode !== "lesson" && mode !== "review" && mode !== "ask") return json({ error: "Nicht erlaubt" }, 403);
    if (mode === "review") {
      const t = topicById(body.topic_id);
      if (!t) return json({ error: "Unbekanntes Thema" }, 400);
      body.native_lang = String(body.native_lang || "de").slice(0, 8);
      admin = admin || createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: row } = await admin.from("grammar_lessons").select("content, model, reviewed").eq("topic_id", t.id).eq("native_lang", body.native_lang).maybeSingle();
      if (!row) return json({ error: "Lektion fehlt" }, 404);
      if (row.reviewed) return json({ result: row.content, reviewed: true });
      const nat = String(body.native_name || LANG[body.native_lang] || body.native_lang);
      const rmodel = Deno.env.get("ANTHROPIC_LESSON_MODEL") || "claude-sonnet-5-5";
      const rr = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: rmodel, max_tokens: 14000, system: SYSTEM, messages: [{ role: "user", content: reviewPrompt(t, row.content, nat) }] }),
      });
      const rd = await rr.json();
      if (!rr.ok) return json({ error: rd?.error?.message || `Claude-Fehler ${rr.status}` }, 502);
      const rt: string = rd.content?.find((c: any) => c.type === "text")?.text ?? "";
      const fixed = JSON.parse(rt.slice(rt.indexOf("{"), rt.lastIndexOf("}") + 1));
      const bad = validLesson(fixed);
      if (bad) return json({ error: `Korrektur unvollständig (${bad})` }, 502);
      if (fixed.exercises.length !== row.content.exercises.length) return json({ error: "Korrektur hat die Übungen verändert" }, 502);
      await admin.from("grammar_lessons").update({ content: fixed, reviewed: true, model: `${row.model} + Lektorat ${rmodel}` }).eq("topic_id", t.id).eq("native_lang", body.native_lang);
      return json({ result: fixed, reviewed: true });
    }
    if (mode === "ask") {
      // Rückfrage zu einem Satz und seiner Erklärung; kurze Antwort als Text, mit Gesprächsverlauf.
      const nat = String(body.native_name || LANG[body.native_lang] || body.native_lang).slice(0, 40);
      const fgn = String(body.foreign_name || LANG[body.foreign_lang] || body.foreign_lang).slice(0, 40);
      const cut = (v: unknown, n: number) => String(v ?? "").slice(0, n);
      const hist = (Array.isArray(body.messages) ? body.messages : []).slice(-8)
        .map((m: any) => ({ role: m?.role === "assistant" ? "assistant" : "user", content: cut(m?.content, 1500) }))
        .filter((m: any) => m.content.trim());
      if (!hist.length || hist[hist.length - 1].role !== "user") return json({ error: "Keine Frage" }, 400);
      while (hist.length && hist[0].role !== "user") hist.shift();
      // Rückfrage zu einer Grundlagen-Lektion: Lektion kommt aus der Datenbank, Antwort von Sonnet.
      const t = body.topic_id ? topicById(body.topic_id) : null;
      let amodel = Deno.env.get("ANTHROPIC_MODEL") || "claude-haiku-5-5", maxTok = 2000, words = 120, about = "einem Satz";
      if (t) {
        admin = admin || createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
        const { data: row } = await admin.from("grammar_lessons").select("content").eq("topic_id", t.id).eq("native_lang", String(body.native_lang || "de").slice(0, 8)).maybeSingle();
        const { exercises: _e, spoken: _s, review_notes: _r, ...lesson } = row?.content || {};
        hist[0].content = `Lektion (${t.level}, „${t.title}“):\n${cut(JSON.stringify(lesson), 9000)}\n${body.focus ? `\nMeine Frage bezieht sich hierauf:\n${cut(body.focus, 1500)}\n` : ""}\nMeine Frage: ${hist[0].content}`;
        amodel = Deno.env.get("ANTHROPIC_ASK_LESSON_MODEL") || "claude-sonnet-5-5"; maxTok = 3000; words = 200; about = "einer Grammatik-Lektion";
      } else {
        hist[0].content = `Satz auf ${nat}: "${cut(body.native_text, 400)}"\nAuf ${fgn}: "${cut(body.foreign_text, 400)}"\n${body.explanation ? `Erklärung dazu: "${cut(body.explanation, 800)}"\n` : ""}\nMeine Frage: ${hist[0].content}`;
      }
      const ar = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model: amodel, max_tokens: maxTok,
          system: `Du bist ein geduldiger, präziser Sprachlehrer für ${fgn}. Die lernende Person hat die Muttersprache ${nat} und stellt eine Rückfrage zu ${about}.
Antworte auf ${nat}, kurz und konkret (höchstens etwa ${words} Wörter), ohne Einleitung und ohne Wiederholung der Frage.
Beispiele auf ${fgn} immer mit Übersetzung. **fett** ist erlaubt, keine Überschriften, keine Tabellen, kein Markdown sonst.
Ist etwas im Satz, in der Erklärung oder in der Lektion fehlerhaft, sag es ehrlich und nenne die richtige Form.`,
          messages: hist,
        }),
      });
      const ad = await ar.json();
      if (!ar.ok) return json({ error: ad?.error?.message || `Claude-Fehler ${ar.status}` }, 502);
      const answer = (ad.content?.find((c: any) => c.type === "text")?.text ?? "").trim();
      if (!answer) {
        console.log("ask: leere Antwort", JSON.stringify({ stop: ad.stop_reason, types: (ad.content || []).map((c: any) => c.type), usage: ad.usage }));
        return json({ error: `Keine Antwort erhalten (${ad.stop_reason || "unbekannt"})` }, 502);
      }
      return json({ result: { answer }, usage: ad.usage });
    }
    if (mode === "lesson") {
      if (!topicById(body.topic_id)) return json({ error: "Unbekanntes Thema" }, 400);
      body.native_lang = String(body.native_lang || "de").slice(0, 8);
      admin = admin || createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: cached } = await admin.from("grammar_lessons").select("content").eq("topic_id", body.topic_id).eq("native_lang", body.native_lang).maybeSingle();
      if (cached) return json({ result: cached.content, cached: true });
    }
    const model = mode === "lesson" ? (Deno.env.get("ANTHROPIC_LESSON_MODEL") || "claude-sonnet-5-5") : (Deno.env.get("ANTHROPIC_MODEL") || "claude-haiku-5-5");

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: mode === "translate" ? 2000 : mode === "lesson" ? 11000 : 6000,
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
