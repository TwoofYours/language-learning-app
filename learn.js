// Lernlogik: Stufensystem 0-5, gezählt in bearbeiteten Karten statt in Tagen.
// Reine Funktionen ohne Datenbankzugriff, damit sie testbar bleiben.

// Nach wie vielen weiteren Karten ein Satz der jeweiligen Stufe wieder „fällig“ ist.
export const INTERVALS = [3, 8, 20, 50, 120, 300];
// „Nochmal zeigen“: Wiedervorlage nach so vielen weiteren bewerteten Karten.
export const REQUEUE_AFTER = { schwer: 5, mittel: 7, leicht: 10 };
// Ungefähr jede fünfte Karte ist ein neuer Satz.
export const NEW_EVERY = 5;

/**
 * Wählt die nächste Karte.
 * @param {object} p
 * @param {Array<{id:string,status:string}>} p.sentences  Sätze im aktuellen Lernbereich
 * @param {Map<string,{level:number,last_seen_step:number|null}>} p.progress  Lernstand je Satz-ID
 * @param {Array<{sentence_id:string,cards_remaining:number,queued_at:string}>} p.requeue  Vormerkungen
 * @param {number} p.step        aktueller Schrittzähler (Anzahl bisher bewerteter Karten)
 * @param {number} p.cardsDone   Karten in dieser Sitzung
 * @param {string|null} p.lastId zuletzt gezeigte Karte
 * @param {() => number} [p.rand]
 * @returns {{id:string, reason:string, note?:string}|null}
 */
export function pickNext({ sentences, progress, requeue, step, cardsDone, lastId = null, rand = Math.random }) {
  const n = sentences.length;
  if (n === 0) return null;
  if (n === 1) return { id: sentences[0].id, reason: "einzig", note: "Nur ein Satz in diesem Bereich – er wird wiederholt." };

  const inScope = new Set(sentences.map((s) => s.id));
  const gap = Math.min(3, n - 1);
  const sinceSeen = (id) => {
    const pr = progress.get(id);
    return pr && pr.last_seen_step != null ? step - pr.last_seen_step : Infinity;
  };
  const blocked = (id) => id === lastId || sinceSeen(id) <= gap;

  // 1. Fällige Vormerkungen zuerst, in stabiler Vormerkreihenfolge.
  const due = requeue
    .filter((r) => inScope.has(r.sentence_id) && r.cards_remaining <= 0 && r.sentence_id !== lastId)
    .sort((a, b) => (a.queued_at < b.queued_at ? -1 : a.queued_at > b.queued_at ? 1 : a.sentence_id.localeCompare(b.sentence_id)));
  if (due.length) return { id: due[0].sentence_id, reason: "vormerkung" };

  const fresh = sentences.filter((s) => !progress.has(s.id));
  const known = sentences.filter((s) => progress.has(s.id));

  // 2. Nur neue Sätze vorhanden: sofort damit lernen.
  if (!known.length) return { id: pickRandom(fresh.filter((s) => s.id !== lastId), rand).id, reason: "neu" };

  // 3. Regelmäßig einen neuen Satz einschieben.
  if (fresh.length && cardsDone % NEW_EVERY === NEW_EVERY - 1) {
    return { id: pickRandom(fresh, rand).id, reason: "neu" };
  }

  // 4. Bekannte Sätze nach „Überfälligkeit“: Karten seit letztem Mal / Intervall der Stufe.
  const scored = known
    .map((s) => {
      const pr = progress.get(s.id);
      const lvl = clampLevel(pr.level);
      let score = sinceSeen(s.id) / INTERVALS[lvl];
      if (s.status === "gelernt") score *= 0.5; // „Gelernt“ kommt seltener, aber nie gar nicht
      score *= 0.85 + rand() * 0.3; // etwas Zufall gegen starre Reihenfolgen
      return { id: s.id, score };
    })
    .sort((a, b) => b.score - a.score);

  const open = scored.filter((x) => !blocked(x.id));
  // Ist gerade nichts Bekanntes fällig, lieber einen neuen Satz nehmen.
  if (fresh.length && (!open.length || open[0].score < 1)) {
    return { id: pickRandom(fresh.filter((s) => s.id !== lastId), rand)?.id ?? fresh[0].id, reason: "neu" };
  }
  if (open.length) return { id: open[0].id, reason: "wiederholung" };
  // Alles innerhalb des Mindestabstands: den am längsten nicht gezeigten nehmen.
  const fallback = scored.filter((x) => x.id !== lastId).sort((a, b) => sinceSeen(b.id) - sinceSeen(a.id))[0];
  return { id: (fallback || scored[0]).id, reason: "wiederholung" };
}

/** Neue Stufe nach einer Bewertung (dieselbe Regel wie in der Datenbankfunktion rate_sentence). */
export function nextLevel(level, rating) {
  if (rating === "schwer") return 0;
  if (rating === "leicht") return Math.min(clampLevel(level) + 1, 5);
  return clampLevel(level);
}

/** Lokale Nachbildung der Vormerk-Fortschreibung (Server macht dasselbe atomar). */
export function advanceRequeue(requeue, ratedId, rating, wantRequeue, scopeIds, queuedAt = new Date().toISOString()) {
  const scope = new Set(scopeIds);
  const next = requeue
    .filter((r) => r.sentence_id !== ratedId)
    .map((r) => (scope.has(r.sentence_id) ? { ...r, cards_remaining: Math.max(r.cards_remaining - 1, 0) } : r));
  if (wantRequeue) next.push({ sentence_id: ratedId, rating, cards_remaining: REQUEUE_AFTER[rating], queued_at: queuedAt });
  return next;
}

/** Sortierung für geordnete Dialoge: Position, dann Erstellzeit, dann ID. */
export function dialogOrder(items) {
  return [...items].sort((a, b) => {
    const pa = a.position ?? Infinity, pb = b.position ?? Infinity;
    if (pa !== pb) return pa - pb;
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
    return String(a.id).localeCompare(String(b.id));
  });
}

/** Ist eine gespeicherte Sitzung für die aktuelle Auswahl fortsetzbar? */
export function canResume(session, selectionKey, scopeSize) {
  if (!session || session.key !== selectionKey || session.finished) return false;
  if (session.view === "dialog") {
    return Number.isInteger(session.dialogIndex) && session.dialogIndex >= 0 && session.dialogIndex < scopeSize;
  }
  return scopeSize > 0 && (session.cardsDone > 0 || !!session.current);
}

function clampLevel(l) {
  const v = Number.isFinite(l) ? Math.round(l) : 0;
  return Math.max(0, Math.min(5, v));
}
function pickRandom(arr, rand) {
  if (!arr.length) return undefined;
  return arr[Math.floor(rand() * arr.length)];
}

// ---------- Aussprache: erkannten Text Wort für Wort mit dem Zielsatz vergleichen ----------
const norm = (w) => w.toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}'’]/gu, "");
const plain = (w) => norm(w).normalize("NFD").replace(/\p{M}/gu, "");
/**
 * Vergleicht den Zielsatz mit dem Erkannten.
 * @returns {{words: Array<{w:string, ok:boolean, near:boolean}>, score:number}}
 *   ok = Wort genau getroffen, near = nur Akzent/Schreibweise anders
 */
export function compareSpeech(target, heard) {
  const T = String(target).split(/\s+/).filter((w) => norm(w));
  const H = String(heard).split(/\s+/).map(plain).filter(Boolean);
  const n = T.length, m = H.length;
  // Längste gemeinsame Teilfolge (akzentunabhängig), damit eingeschobene oder fehlende Wörter nicht alles verschieben.
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i][j] = plain(T[i]) === H[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const hit = new Array(n).fill(false);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (plain(T[i]) === H[j]) { hit[i] = true; i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  const words = T.map((w, i) => ({ w, ok: hit[i], near: false }));
  // Fast getroffen: kleiner Tippabstand zu einem nicht zugeordneten gehörten Wort
  words.forEach((x) => { if (!x.ok && H.some((h) => close(plain(x.w), h))) x.near = true; });
  const score = n ? Math.round(((words.filter((x) => x.ok).length + 0.5 * words.filter((x) => x.near).length) / n) * 100) : 0;
  return { words, score };
}
function close(a, b) {
  if (!a || !b || Math.abs(a.length - b.length) > 2) return false;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length] <= (a.length > 5 ? 2 : 1);
}
