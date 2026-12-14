# Language Learning App

Ganze, natürliche Sätze sammeln, lernen und anhören. Nachfolger der Vibe-App „Phrase Trainer / LinguaSätze“ aus monday, ohne monday und Make.

- **Oberfläche:** `index.html` (reines HTML/JS) mit Service Worker (`sw.js`), installierbar auf iPhone und Android, gehostet über GitHub Pages – Look und Anmeldung (Link oder Code per E-Mail) wie Portal und Truck Damage Check
- **Sprachen:** Muttersprache und Lernsprache frei wählbar; jedes Sprachpaar hat eigene Sätze, Sammlungen und Lernstand
- **Offline:** Sätze, Lernstand und Audios liegen auf dem Gerät; Bewertungen ohne Netz werden nachgereicht (doppelt gesendete werden über die Ereignis-ID ignoriert)
- **Portal:** Adresse `https://twoofyours.github.io/language-learning-app/` als Kachel eintragen. Supabase-Adresse und -Schlüssel stehen oben in `index.html`; für eine gemeinsame Anmeldung mit dem Portal dort das Projekt LKW-Module eintragen und das Schema aus `supabase/migrations` dort anlegen
- **Lernlogik:** `learn.js` – Stufen 0–5 (Schwer → 0, Mittel bleibt, Leicht +1), Abstand gezählt in Karten: 3 / 8 / 20 / 50 / 120 / 300; neue Sätze etwa jede 5. Karte; „Nochmal zeigen“ nach 5 / 7 / 10 Karten
- **Daten:** Supabase-Projekt `language-learning-app` (Projekt-ID qlqjomlidjcpwxqufuyh) (Frankfurt), Lernstand pro Nutzer, Zeilenrechte (RLS) für alle Tabellen
- **KI:** Edge Function `ai` → Claude Haiku (Secret `ANTHROPIC_API_KEY`)
- **Aussprache:** Edge Function `speech` → ElevenLabs Speech to Text; `compareSpeech` in `learn.js` vergleicht Wort für Wort
- **Audio:** Edge Function `audio` → ElevenLabs, Stimme Charlie, Tempo 0,80 (Secret `ELEVENLABS_API_KEY`), MP3s im privaten Bucket `audio`
