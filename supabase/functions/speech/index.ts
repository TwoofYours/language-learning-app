// Edge Function "speech": Aufnahme des Nutzers -> Text (ElevenLabs Speech to Text).
// Die App vergleicht den erkannten Text danach Wort für Wort mit dem richtigen Satz.
// Secrets: ELEVENLABS_API_KEY (braucht die Berechtigung "Speech to Text"), ELEVENLABS_STT_MODEL (optional, Standard scribe_v1)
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
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return json({ error: "Nicht angemeldet" }, 401);
    // Nur freigeschaltete Adressen (Tabelle allowed_emails) dürfen Kosten verursachen.
    const { data: allowed } = await sb.rpc("is_allowed");
    if (!allowed) return json({ error: "Kein Zugang – diese E-Mail-Adresse ist nicht freigeschaltet." }, 403);
    const key = Deno.env.get("ELEVENLABS_API_KEY");
    if (!key) return json({ error: "ELEVENLABS_API_KEY fehlt in Supabase" }, 500);

    const form = await req.formData();
    const file = form.get("file");
    const lang = String(form.get("lang") || "").slice(0, 8);
    if (!(file instanceof File) || file.size === 0) return json({ error: "Keine Aufnahme erhalten" }, 400);
    if (file.size > 5_000_000) return json({ error: "Aufnahme zu lang" }, 400);

    const out = new FormData();
    out.append("model_id", Deno.env.get("ELEVENLABS_STT_MODEL") || "scribe_v1");
    out.append("file", file, file.name || "aufnahme.webm");
    if (lang) out.append("language_code", lang);
    out.append("tag_audio_events", "false");
    const r = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: out });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = data?.detail?.message || data?.detail || `Fehler ${r.status}`;
      const hint = r.status === 401 || r.status === 403 ? " – ist beim ElevenLabs-Schlüssel „Speech to Text“ freigegeben?" : "";
      return json({ error: `Spracherkennung: ${typeof msg === "string" ? msg : JSON.stringify(msg)}${hint}` }, 502);
    }
    return json({ text: String(data.text || "").trim(), language: data.language_code || null });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
