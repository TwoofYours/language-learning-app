# Language Learning App

Ganze, natürliche Sätze sammeln, lernen und anhören. Nachfolger der Vibe-App „Phrase Trainer / LinguaSätze“ aus monday, ohne monday und Make.

- **Oberfläche:** `index.html` (reines HTML/JS) mit Service Worker (`sw.js`), installierbar auf iPhone und Android, gehostet über GitHub Pages
- **Lernlogik:** `learn.js` – Stufen 0–5 (Schwer → 0, Mittel bleibt, Leicht +1), Abstand gezählt in Karten: 3 / 8 / 20 / 50 / 120 / 300; neue Sätze etwa jede 5. Karte; „Nochmal zeigen“ nach 5 / 7 / 10 Karten
- **Daten:** Supabase-Projekt `language-learning-app` (Frankfurt), Lernstand pro Nutzer, Zeilenrechte (RLS) für alle Tabellen
- **KI:** Edge Function `ai` → Claude Haiku (Secret `ANTHROPIC_API_KEY`)
- **Audio:** Edge Function `audio` → ElevenLabs, Stimme Charlie, Tempo 0,80 (Secret `ELEVENLABS_API_KEY`), MP3s im privaten Bucket `audio`
