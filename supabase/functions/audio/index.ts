// Edge Function "audio": erzeugt die fremdsprachige MP3 mit ElevenLabs (Tempo 0,80)
// und legt sie im privaten Bucket "audio" unter <user-id>/<satz-id>.mp3 ab.
// Ersetzt die frühere Kette monday-Webhook -> Make -> ElevenLabs -> monday.
// Secrets: ELEVENLABS_API_KEY (Pflicht), ELEVENLABS_VOICE_ID (optional, Standard Charlie),
//          ELEVENLABS_MODEL (optional, Standard eleven_multilingual_v2)
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let sentenceId = "";
  let lockedId = ""; // nur einen selbst gesperrten Satz im Fehlerfall markieren
  try {
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Nicht angemeldet" }, 401);
    // Nur freigeschaltete Adressen (Tabelle allowed_emails) dürfen Kosten verursachen.
    const { data: allowed } = await userClient.rpc("is_allowed");
    if (!allowed) return json({ error: "Kein Zugang – diese E-Mail-Adresse ist nicht freigeschaltet." }, 403);

    const apiKey = Deno.env.get("ELEVENLABS_API_KEY");
    // Wunschstimme: "Charlie" aus der Stimmen-Bibliothek (wie in der alten App, per Secret überschreibbar).
    // Im kostenlosen ElevenLabs-Tarif sind Bibliotheksstimmen über die API gesperrt; dann wird die
    // mehrsprachige Standardstimme "Charlie" genommen, die in jedem Tarif erlaubt ist.
    const voice = Deno.env.get("ELEVENLABS_VOICE_ID") || "7AJyv0vI6pBx5JTb9p6C";
    const fallbackVoice = "IKne3meq5aSn9XLyUdCD";
    if (!apiKey) return json({ error: "ELEVENLABS_API_KEY fehlt in Supabase" }, 500);

    const body = await req.json();

    // Lektion vorlesen: Charlie spricht nur die fremdsprachigen Abschnitte der Sprechfassung.
    // Jede Aufnahme wird einmal erzeugt und für alle gespeichert (Ordner lessons/), danach nur noch abgerufen.
    if (body.lesson_topic) {
      const topic = String(body.lesson_topic).slice(0, 40), nat = String(body.native_lang || "de").slice(0, 8), i = Number(body.segment);
      const { data: row } = await admin.from("grammar_lessons").select("content").eq("topic_id", topic).eq("native_lang", nat).maybeSingle();
      const seg = row?.content?.spoken?.[i];
      const lang = topic.split("-")[0];
      if (!seg || seg.lang !== lang || !String(seg.text || "").trim()) return json({ error: "Abschnitt nicht gefunden" }, 404);
      const file = `${topic}-${nat}-${i}.mp3`, path = `lessons/${file}`;
      const { data: found } = await admin.storage.from("audio").list("lessons", { search: file, limit: 1 });
      if (!found?.some((f: any) => f.name === file)) {
        const speakText = (v: string) => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${v}?output_format=mp3_44100_128`, {
          method: "POST",
          headers: { "xi-api-key": apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
          body: JSON.stringify({ text: String(seg.text).slice(0, 600), model_id: Deno.env.get("ELEVENLABS_MODEL") || "eleven_multilingual_v2", voice_settings: { speed: 0.8 } }),
        });
        let r = await speakText(voice);
        if (!r.ok && voice !== fallbackVoice && [402, 403, 404].includes(r.status)) { await r.body?.cancel(); r = await speakText(fallbackVoice); }
        if (!r.ok) return json({ error: `ElevenLabs ${r.status}: ${(await r.text()).slice(0, 200)}` }, 502);
        const up = await admin.storage.from("audio").upload(path, new Uint8Array(await r.arrayBuffer()), { contentType: "audio/mpeg", upsert: true });
        if (up.error) throw up.error;
      }
      const { data: signed, error: se } = await admin.storage.from("audio").createSignedUrl(path, 3600);
      if (se) throw se;
      return json({ url: signed.signedUrl, key: path });
    }

    sentenceId = String(body.sentence_id || "");
    const replace = body.replace === true;

    // Lesen über den Nutzer-Client: RLS stellt sicher, dass es sein eigener Satz ist.
    const { data: s, error } = await userClient
      .from("sentences").select("id, owner_id, foreign_text, foreign_lang, audio_path, audio_status")
      .eq("id", sentenceId).maybeSingle();
    if (error) throw error;
    if (!s) return json({ error: "Satz nicht gefunden" }, 404);
    if (!s.foreign_text?.trim()) return json({ error: "Kein fremdsprachiger Text vorhanden" }, 400);
    if (s.audio_path && !replace) return json({ ok: true, skipped: "Audio ist bereits vorhanden", audio_path: s.audio_path });

    // Sperre gegen doppelte Erzeugung: nur ein Lauf pro Satz gleichzeitig.
    const { data: locked } = await admin.from("sentences")
      .update({ audio_status: "in_arbeit", audio_error: null })
      .eq("id", s.id).neq("audio_status", "in_arbeit").select("id");
    if (!locked?.length) return json({ ok: true, skipped: "Audio wird bereits erzeugt" });
    lockedId = s.id;

    const speak = (v: string) => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${v}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({
        text: s.foreign_text,
        model_id: Deno.env.get("ELEVENLABS_MODEL") || "eleven_multilingual_v2",
        voice_settings: { speed: 0.8 },
      }),
    });
    let tts = await speak(voice);
    if (!tts.ok && voice !== fallbackVoice && [402, 403, 404].includes(tts.status)) {
      await tts.body?.cancel();
      tts = await speak(fallbackVoice);
    }
    if (!tts.ok) throw new Error(`ElevenLabs ${tts.status}: ${(await tts.text()).slice(0, 300)}`);
    const mp3 = new Uint8Array(await tts.arrayBuffer());

    const path = `${s.owner_id}/${s.id}.mp3`;
    const up = await admin.storage.from("audio").upload(path, mp3, { contentType: "audio/mpeg", upsert: true });
    if (up.error) throw up.error;

    await admin.from("sentences").update({ audio_path: path, audio_status: "vorhanden", audio_error: null }).eq("id", s.id);
    return json({ ok: true, audio_path: path });
  } catch (e) {
    const msg = String((e as Error).message || e);
    if (lockedId) {
      await admin.from("sentences").update({ audio_status: "fehler", audio_error: msg.slice(0, 500) }).eq("id", lockedId);
    }
    return json({ error: msg }, 500);
  }
});
