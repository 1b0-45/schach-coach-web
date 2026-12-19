import { Chess } from './lib/chess.js';

/* ---------- Kleinkram ---------- */
const $ = (id) => document.getElementById(id);
const FIG = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const DEUTSCH = { K: 'K', Q: 'D', R: 'T', B: 'L', N: 'S' };
const de = (san) => san.replace(/^[KQRBN]/, (m) => DEUTSCH[m]).replace(/=([QRBN])/, (_, m) => '=' + DEUTSCH[m]);
const FARBE = { Brillant: '#1BACA6', 'Toller Zug': '#5B8DEF', Bester: '#81B64C', Hervorragend: '#96BC4B', Gut: '#8FA3B8',
  Ungenauigkeit: '#F7C631', Fehler: '#E58F2A', Patzer: '#CA3431' };
const ZEICHEN = { Bester: '★', Hervorragend: '!', Gut: '✓', Ungenauigkeit: '?!', Fehler: '?', Patzer: '??' };
const SATZ = { Bester: 'der beste Zug', Hervorragend: 'hervorragend', Gut: 'gut', Ungenauigkeit: 'eine Ungenauigkeit',
  Fehler: 'ein Fehler', Patzer: 'ein Patzer' };
const STUFEN_GRENZEN = [[2, 'Hervorragend'], [5, 'Gut'], [10, 'Ungenauigkeit'], [20, 'Fehler']];
const chip = (stufe) => stufe && ZEICHEN[stufe] ? `<span class="chip" style="background:${FARBE[stufe]}">${ZEICHEN[stufe]}</span>` : '';
const wc = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);        // Gewinnchance von Weiß in %
const wcFarbe = (cp, farbe) => (farbe === 'w' ? wc(cp) : 100 - wc(cp));
const genauZug = (v) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * v) - 3.1669));
function genauigkeit(verluste) {
  if (!verluste.length) return null;
  const w = verluste.map((v) => Math.max(0.5, genauZug(v)));
  const mittel = w.reduce((a, b) => a + b, 0) / w.length;
  const harm = w.length / w.reduce((a, b) => a + 1 / b, 0);
  return (mittel + harm) / 2;
}
const stufeVon = (verlust, warBester) => {
  if (warBester) return 'Bester';
  for (const [g, n] of STUFEN_GRENZEN) if (verlust <= g) return n;
  return 'Patzer';
};
const speichern = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const laden = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

/* ---------- Engine (Stockfish im Browser) ---------- */
class Engine {
  constructor() {
    this.cb = null;
    this.q = Promise.resolve();
    this.cache = new Map();
    this.w = new Worker('lib/stockfish-19-lite-single.js');
    this.w.onmessage = (e) => { const l = typeof e.data === 'string' ? e.data : String(e.data); if (this.cb) this.cb(l); };
    this.ready = this._init();
  }
  send(c) { this.w.postMessage(c); }
  _wait(pred) { return new Promise((res) => { this.cb = (l) => { if (pred(l)) { this.cb = null; res(l); } }; }); }
  async _init() {
    this.send('uci'); await this._wait((l) => l === 'uciok');
    this.send('isready'); await this._wait((l) => l === 'readyok');
  }
  /** Rechnet eine Stellung. Gibt {linien:[{cp (aus Sicht Weiß), pv}], best} zurück. */
  analyse(fen, { depth = 10, multipv = 1, movetime = 0, opts = {} } = {}) {
    const lauf = async () => {
      await this.ready;
      const vorgabe = { 'Skill Level': 20, UCI_LimitStrength: 'false', MultiPV: multipv };
      for (const [k, v] of Object.entries({ ...vorgabe, ...opts })) this.send(`setoption name ${k} value ${v}`);
      this.send('position fen ' + fen);
      const weissAmZug = fen.split(' ')[1] === 'w';
      return new Promise((resolve) => {
        const linien = [];
        this.cb = (l) => {
          if (l.startsWith('info') && l.includes(' pv ') && l.includes(' score ')) {
            const mp = / multipv (\d+)/.exec(l); const sc = / score (cp|mate) (-?\d+)/.exec(l); const pv = / pv (.+)$/.exec(l);
            let cp = sc[1] === 'cp' ? +sc[2] : (+sc[2] > 0 ? 1 : -1) * (10000 - Math.abs(+sc[2]));
            if (!weissAmZug) cp = -cp;
            linien[(mp ? +mp[1] : 1) - 1] = { cp, pv: pv[1].split(' ') };
          } else if (l.startsWith('bestmove')) {
            this.cb = null;
            resolve({ linien: linien.filter(Boolean), best: l.split(' ')[1] });
          }
        };
        this.send(movetime ? `go movetime ${movetime}` : `go depth ${depth}`);
      });
    };
    const p = this.q.then(lauf);
    this.q = p.catch(() => {});
    return p;
  }
  /** Bewertung einer Stellung (mit Zwischenspeicher): {cp aus Sicht Weiß, best} */
  async bewerte(fen, depth = 11) {
    const schluessel = fen.split(' ').slice(0, 4).join(' ') + depth;
    if (this.cache.has(schluessel)) return this.cache.get(schluessel);
    const r = await this.analyse(fen, { depth });
    const ergebnis = { cp: r.linien[0] ? r.linien[0].cp : 0, best: r.best };
    this.cache.set(schluessel, ergebnis);
    return ergebnis;
  }
}

/* ---------- Bots (wie im Windows-Programm) ---------- */
const STUFEN = [
  { name: 'Anfänger (ca. 600)', opts: { 'Skill Level': 0 }, depth: 1, fehler: 0.85, maxv: 50 },
  { name: 'Leicht (ca. 800)', opts: { 'Skill Level': 0 }, depth: 1, fehler: 0.65, maxv: 38 },
  { name: 'Einsteiger (ca. 1100)', opts: { 'Skill Level': 0 }, depth: 3, fehler: 0.45, maxv: 26 },
  { name: 'Mittel (ca. 1400)', opts: { 'Skill Level': 0 }, depth: 3, fehler: 0.25, maxv: 16 },
  { name: 'Klub (ca. 1700)', opts: { 'Skill Level': 3 }, depth: 3, fehler: 0.12, maxv: 10 },
  { name: 'Stark (ca. 2000)', opts: { UCI_LimitStrength: 'true', UCI_Elo: 2000 }, movetime: 300, fehler: 0 },
  { name: 'Experte (ca. 2300)', opts: { 'Skill Level': 12 }, depth: 8, fehler: 0 },
  { name: 'Meister (ca. 2600)', opts: { 'Skill Level': 18 }, depth: 12, fehler: 0 },
];
async function botZug(engine, fen, stufe) {
  const s = STUFEN[stufe];
  if (s.fehler && Math.random() < s.fehler) {
    // Menschlicher Fehler: ein plausibler, aber etwas schlechterer Zug aus den besten sechs
    const r = await engine.analyse(fen, { depth: 8, multipv: 6 });
    const farbe = fen.split(' ')[1];
    if (r.linien.length >= 2) {
      const chancen = r.linien.map((l) => wcFarbe(l.cp, farbe));
      const beste = Math.max(...chancen);
      const kand = r.linien.map((l, i) => ({ zug: l.pv[0], v: beste - chancen[i] })).filter((k) => k.v >= 4 && k.v <= s.maxv);
      if (kand.length) {
        const g = kand.map((k) => 1 / (1 + k.v)); let x = Math.random() * g.reduce((a, b) => a + b, 0);
        for (let i = 0; i < kand.length; i++) { x -= g[i]; if (x <= 0) return kand[i].zug; }
        return kand[kand.length - 1].zug;
      }
    }
  }
  const r = await engine.analyse(fen, { depth: s.depth || 8, movetime: s.movetime || 0, opts: s.opts });
  return r.best;
}

/* ---------- Brett ---------- */
class BrettAnsicht {
  constructor(el, beiKlick) { this.el = el; this.beiKlick = beiKlick; this.gedreht = false; }
  zeige(chess, { letzt = null, sel = null, ziele = [], tipp = [] } = {}) {
    const brett = chess.board();   // Reihe 8 zuerst
    const imSchach = chess.inCheck() ? chess.turn() : null;
    let html = '';
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const zeile = this.gedreht ? 7 - r : r; const spalte = this.gedreht ? 7 - f : f;
      const feld = 'abcdefgh'[spalte] + (8 - zeile);
      const p = brett[zeile][spalte];
      const hell = (spalte + (8 - zeile)) % 2 === 1;
      const kl = ['feld', hell ? 'h' : 'd'];
      if (letzt && (letzt.from === feld || letzt.to === feld)) kl.push('letzt');
      if (sel === feld) kl.push('sel');
      if (tipp.includes(feld)) kl.push('tipp');
      const ziel = ziele.find((z) => z.to === feld);
      if (ziel) { kl.push('ziel'); if (p || ziel.flags.includes('e')) kl.push('schlag'); }
      if (p && p.type === 'k' && p.color === imSchach) kl.push('schach');
      const koord = (r === 7 ? `<span class="koord u">${feld[0]}</span>` : '') + (f === 0 ? `<span class="koord l">${feld[1]}</span>` : '');
      html += `<div class="${kl.join(' ')}" data-f="${feld}">${koord}${p ? `<span class="figur ${p.color === 'w' ? 'w' : 's'}">${FIG[p.type]}︎</span>` : ''}</div>`;
    }
    this.el.innerHTML = html;
    this.el.querySelectorAll('.feld').forEach((d) => d.addEventListener('click', () => this.beiKlick && this.beiKlick(d.dataset.f)));
  }
}
const setzeBalken = (id, cp) => { $(id).style.height = (cp == null ? 50 : wc(cp)) + '%'; };

/* ---------- Zugliste ---------- */
function zeichneZugliste(el, plies, jetzt, beiKlick) {
  let h = '';
  plies.forEach((p, i) => {
    if (i % 2 === 0) h += `<span class="nr">${i / 2 + 1}.</span>`;
    h += `<span class="zug${i === jetzt ? ' jetzt' : ''}" data-i="${i}">${de(p.san)}${chip(p.stufe)}</span>`;
  });
  el.innerHTML = h;
  if (beiKlick) el.querySelectorAll('.zug').forEach((s) => s.addEventListener('click', () => beiKlick(+s.dataset.i)));
  const j = el.querySelector('.jetzt'); if (j) j.scrollIntoView({ block: 'nearest' });
}

/* ---------- Tabs ---------- */
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('aktiv', x === b));
  document.querySelectorAll('.seite').forEach((s) => { s.hidden = s.id !== b.dataset.tab; });
}));
$('legende').innerHTML = Object.keys(ZEICHEN).map((s) => `<div class="leg">${chip(s)} <b>${s}</b> <span class="leise">${s === 'Bester' ? 'der Zug, den Stockfish gewählt hätte'
  : s === 'Hervorragend' ? 'kostet bis 2 % Gewinnchance' : s === 'Gut' ? 'bis 5 %' : s === 'Ungenauigkeit' ? 'bis 10 %'
  : s === 'Fehler' ? 'bis 20 %' : 'mehr als 20 % Gewinnchance weg'}</span></div>`).join('');

let engine;
try { engine = new Engine(); } catch (e) { document.body.insertAdjacentHTML('afterbegin', '<div class="karte" style="margin:12px">Dein Browser kann die Schach-Engine nicht starten (Web Worker fehlt).</div>'); throw e; }

/* ---------- SPIELEN ---------- */
$('stufe').innerHTML = STUFEN.map((s, i) => `<option value="${i}">${s.name}</option>`).join('');
const einst = laden('sc_einst', { farbe: 'w', stufe: 3 });
$('farbe').value = einst.farbe; $('stufe').value = einst.stufe;

const spiel = { chess: null, ich: 'w', stufe: 3, plies: [], busy: false, sel: null, letzt: null, tipp: [], ende: false, cp: null, gen: 0, tipps: 0 };
const brett1 = new BrettAnsicht($('brett1'), (f) => klick(f));

function zeichne1() {
  const c = spiel.chess;
  const ziele = spiel.sel ? c.moves({ square: spiel.sel, verbose: true }) : [];
  brett1.zeige(c, { letzt: spiel.letzt, sel: spiel.sel, ziele, tipp: spiel.tipp });
  zeichneZugliste($('zugliste1'), spiel.plies, spiel.plies.length - 1);
  setzeBalken('evalweiss', spiel.cp);
}
const rueck = (titel, text = '', farbe = '') => {
  $('rueckmeldung').innerHTML = `<div class="rueck-titel" style="color:${farbe || 'inherit'}">${titel}</div><div class="leise">${text}</div>`;
};

$('start').addEventListener('click', () => {
  let farbe = $('farbe').value; if (farbe === 'z') farbe = Math.random() < 0.5 ? 'w' : 'b';
  speichern('sc_einst', { farbe: $('farbe').value, stufe: +$('stufe').value });
  Object.assign(spiel, { chess: new Chess(), ich: farbe, stufe: +$('stufe').value, plies: [], busy: false, sel: null, letzt: null,
    tipp: [], ende: false, cp: null, gen: spiel.gen + 1, tipps: 0 });
  brett1.gedreht = farbe === 'b';
  $('setup').hidden = true; $('ende').hidden = true; $('spiel').hidden = false;
  rueck('Los geht’s', farbe === 'w' ? 'Du spielst Weiß. Tippe eine Figur an, dann das Zielfeld.' : 'Du spielst Schwarz. Der Bot beginnt.');
  zeichne1();
  if (farbe === 'b') botDran();
});

function klick(feld) {
  if (spiel.busy || spiel.ende || spiel.chess.turn() !== spiel.ich) return;
  const c = spiel.chess;
  spiel.tipp = [];
  if (spiel.sel) {
    const zuege = c.moves({ square: spiel.sel, verbose: true }).filter((m) => m.to === feld);
    if (zuege.length) { ziehe(zuege.find((m) => m.promotion === 'q') || zuege[0]); return; }
  }
  const p = c.get(feld);
  spiel.sel = p && p.color === spiel.ich ? feld : null;
  zeichne1();
}

async function ziehe(m) {
  const c = spiel.chess; const gen = spiel.gen;
  const fenVor = c.fen();
  const mover = c.turn();
  const zug = c.move({ from: m.from, to: m.to, promotion: m.promotion });
  spiel.sel = null; spiel.letzt = { from: zug.from, to: zug.to };
  const ply = { san: zug.san, uci: zug.from + zug.to + (zug.promotion || ''), von: mover, stufe: null, verlust: null, fenVor };
  spiel.plies.push(ply); spiel.busy = true; spiel.tipp = [];
  zeichne1();
  rueck('Stockfish prüft ...', de(zug.san));
  try {
    const vor = await engine.bewerte(fenVor);
    const nach = c.isGameOver() ? { cp: c.isCheckmate() ? (mover === 'w' ? 10000 : -10000) : 0, best: null } : await engine.bewerte(c.fen());
    if (gen !== spiel.gen) return;
    const verlust = Math.max(0, wcFarbe(vor.cp, mover) - wcFarbe(nach.cp, mover));
    ply.verlust = verlust; ply.stufe = stufeVon(verlust, vor.best === ply.uci);
    spiel.cp = nach.cp;
    let text = `${Math.round(verlust)} % Gewinnchance verloren.`;
    if (ply.stufe !== 'Bester' && vor.best) {
      const t = new Chess(fenVor); const b = t.move({ from: vor.best.slice(0, 2), to: vor.best.slice(2, 4), promotion: vor.best[4] });
      text += ` Besser war ${de(b.san)}.`;
    }
    rueck(`${chip(ply.stufe)} ${de(zug.san)} ist ${SATZ[ply.stufe]}`, ply.stufe === 'Bester' || ply.stufe === 'Hervorragend' ? 'Stark gespielt.' : text, FARBE[ply.stufe]);
  } catch (e) { rueck('Bewertung nicht möglich', String(e)); }
  zeichne1();
  if (gen !== spiel.gen) return;
  spiel.busy = false;
  if (pruefeEnde()) return;
  botDran();
}

async function botDran() {
  const gen = spiel.gen; const c = spiel.chess;
  spiel.busy = true; $('zurueck').disabled = true;
  const uci = await botZug(engine, c.fen(), spiel.stufe);
  if (gen !== spiel.gen) return;
  const fenVor = c.fen(); const mover = c.turn();
  const z = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  spiel.plies.push({ san: z.san, uci, von: mover, stufe: null, fenVor });
  spiel.letzt = { from: z.from, to: z.to };
  spiel.busy = false; $('zurueck').disabled = false;
  zeichne1();
  if (pruefeEnde()) return;
  // Stellung für den nächsten Zug schon mal rechnen (macht die Bewertung danach schneller)
  engine.bewerte(c.fen()).catch(() => {});
}

function pruefeEnde(aufgegeben = false, remis = false) {
  const c = spiel.chess;
  let titel = null; let ergebnis = null;
  if (aufgegeben) { titel = 'Du hast aufgegeben'; ergebnis = 'Niederlage'; }
  else if (remis) { titel = 'Remis vereinbart'; ergebnis = 'Remis'; }
  else if (c.isCheckmate()) { const ichMatt = c.turn() === spiel.ich; titel = ichMatt ? 'Schachmatt, du hast verloren' : 'Schachmatt, du hast gewonnen!'; ergebnis = ichMatt ? 'Niederlage' : 'Sieg'; }
  else if (c.isDraw()) { titel = c.isStalemate() ? 'Patt: Remis' : c.isThreefoldRepetition() ? 'Remis durch dreifache Stellungswiederholung' : 'Remis'; ergebnis = 'Remis'; }
  if (!titel) return false;
  spiel.ende = true; spiel.gen++;
  const meine = spiel.plies.filter((p) => p.von === spiel.ich && p.verlust != null);
  const genau = genauigkeit(meine.map((p) => p.verlust));
  const zahl = {}; meine.forEach((p) => { zahl[p.stufe] = (zahl[p.stufe] || 0) + 1; });
  const schlimm = meine.reduce((a, p) => (!a || p.verlust > a.verlust ? p : a), null);
  const hist = laden('sc_hist', []);
  if (meine.length) { hist.unshift({ datum: new Date().toLocaleDateString('de-DE'), stufe: STUFEN[spiel.stufe].name.split(' (')[0], ergebnis, genau: Math.round(genau) }); speichern('sc_hist', hist.slice(0, 15)); }
  const e = $('ende'); e.hidden = false; $('spiel').hidden = true;
  const pgn = c.pgn();
  e.innerHTML = `<h2>${titel}</h2><div class="gross">${genau == null ? '–' : Math.round(genau) + ' %'}</div><div class="leise">deiner Züge waren genau (${meine.length} Züge bewertet, ${spiel.tipps} Tipps)</div>
    <div class="stufen">${Object.keys(ZEICHEN).filter((s) => zahl[s]).map((s) => `${chip(s)} ${zahl[s]}`).join(' &nbsp; ')}</div>
    ${schlimm && schlimm.verlust >= 10 ? `<p>Größter Fehler: <b>${de(schlimm.san)}</b> (−${Math.round(schlimm.verlust)} %).</p>` : '<p>Kein großer Fehler. Das war sauber.</p>'}
    <button class="haupt" id="nochmal">Neue Partie</button><button id="kopiere" style="width:100%;margin-top:8px">PGN kopieren (zum Analysieren)</button>`;
  $('nochmal').onclick = () => { e.hidden = true; $('setup').hidden = false; zeigeHistorie(); };
  $('kopiere').onclick = async () => { try { await navigator.clipboard.writeText(pgn); $('kopiere').textContent = 'Kopiert ✓'; } catch { $('kopiere').textContent = pgn; } };
  return true;
}

$('tipp').addEventListener('click', async () => {
  if (spiel.busy || spiel.ende || spiel.chess.turn() !== spiel.ich) return;
  spiel.busy = true; spiel.sel = null;
  const r = await engine.bewerte(spiel.chess.fen());
  spiel.busy = false; spiel.tipps++;
  if (r.best) { spiel.tipp = [r.best.slice(0, 2), r.best.slice(2, 4)]; rueck('Tipp', 'Die grünen Felder zeigen den besten Zug. Tipps zählen in der Zusammenfassung.', '#81B64C'); }
  zeichne1();
});
$('zurueck').addEventListener('click', () => {
  if (spiel.busy || spiel.ende || spiel.chess.turn() !== spiel.ich || spiel.plies.length < (spiel.ich === 'w' ? 2 : 3)) return;
  spiel.chess.undo(); spiel.chess.undo(); spiel.plies.splice(-2, 2);
  const l = spiel.chess.history({ verbose: true }).pop(); spiel.letzt = l ? { from: l.from, to: l.to } : null;
  spiel.sel = null; spiel.tipp = []; spiel.cp = null; rueck('Zug zurückgenommen'); zeichne1();
});
$('aufgeben').addEventListener('click', () => { if (!spiel.ende && confirm('Wirklich aufgeben?')) pruefeEnde(true); });
$('remis').addEventListener('click', async () => {
  if (spiel.busy || spiel.ende || spiel.chess.turn() !== spiel.ich) return;
  if (spiel.plies.length < 20) { rueck('Remis', 'Dafür ist es noch zu früh. Spiel erst ein paar Züge.', '#E58F2A'); return; }
  spiel.busy = true; rueck('Remis', 'Der Bot überlegt ...');
  const r = await engine.bewerte(spiel.chess.fen());
  spiel.busy = false;
  const bot = spiel.ich === 'w' ? 'b' : 'w';
  if (wcFarbe(r.cp, bot) <= 50) pruefeEnde(false, true); else rueck('Remis', 'Der Bot lehnt ab. Er steht besser und will weiterspielen.', '#E58F2A');
});

function zeigeHistorie() {
  const h = laden('sc_hist', []);
  $('historie').innerHTML = h.length ? `<h3>Deine letzten Partien</h3><div class="eloliste">${h.map((x) => `<div><span>${x.datum} · ${x.stufe}</span><span>${x.ergebnis} · ${x.genau} %</span></div>`).join('')}</div>` : '';
}
zeigeHistorie();

/* ---------- ANALYSE ---------- */
const analyse = { fens: [], plies: [], cps: [], jetzt: 0, gedreht: false };
const brett2 = new BrettAnsicht($('brett2'), null);

$('analysiere').addEventListener('click', async () => {
  const text = $('pgn').value.trim();
  if (!text) { $('fortschritt').textContent = 'Bitte füge zuerst eine Partie ein.'; return; }
  const c = new Chess();
  try { c.loadPgn(text); } catch (e) { $('fortschritt').textContent = 'Das PGN konnte nicht gelesen werden: ' + e.message; return; }
  const zuege = c.history({ verbose: true });
  if (!zuege.length) { $('fortschritt').textContent = 'In diesem Text stehen keine Züge.'; return; }
  const fens = zuege.map((z) => z.before); fens.push(zuege[zuege.length - 1].after);
  $('analysiere').disabled = true;
  const evals = [];
  try {
    for (let i = 0; i < fens.length; i++) {
      $('fortschritt').textContent = `Analysiere Stellung ${i + 1} von ${fens.length} ...`;
      const t = new Chess(fens[i]);
      evals.push(t.isCheckmate() ? { cp: t.turn() === 'w' ? -10000 : 10000, best: null } : t.isDraw() ? { cp: 0, best: null } : await engine.bewerte(fens[i], 10));
    }
  } catch (e) { $('fortschritt').textContent = 'Fehler: ' + e; $('analysiere').disabled = false; return; }
  const plies = zuege.map((z, i) => {
    const von = z.color;
    const verlust = Math.max(0, wcFarbe(evals[i].cp, von) - wcFarbe(evals[i + 1].cp, von));
    const uci = z.from + z.to + (z.promotion || '');
    return { san: z.san, uci, von, verlust, stufe: stufeVon(verlust, evals[i].best === uci), best: evals[i].best, fenVor: z.before };
  });
  Object.assign(analyse, { fens, plies, cps: evals.map((e) => e.cp), jetzt: 0, gedreht: false, kopf: c.header() });
  $('fortschritt').textContent = ''; $('analysiere').disabled = false;
  $('pgnbox').hidden = true; $('analysebereich').hidden = false;
  zeichne2();
});
function infoText() {
  const g = (f) => { const x = genauigkeit(analyse.plies.filter((p) => p.von === f).map((p) => p.verlust)); return x == null ? '–' : Math.round(x) + ' %'; };
  const k = analyse.kopf || {};
  return `<b>${k.White || 'Weiß'} – ${k.Black || 'Schwarz'}</b> ${k.Result || ''}<div class="leise">Genauigkeit: Weiß ${g('w')} · Schwarz ${g('b')}</div>`;
}
function zeichne2() {
  const c = new Chess(analyse.fens[analyse.jetzt]);
  const p = analyse.jetzt > 0 ? analyse.plies[analyse.jetzt - 1] : null;
  const letzt = p ? (() => { const m = new Chess(p.fenVor).move({ from: p.uci.slice(0, 2), to: p.uci.slice(2, 4), promotion: p.uci[4] }); return { from: m.from, to: m.to }; })() : null;
  brett2.gedreht = analyse.gedreht;
  brett2.zeige(c, { letzt });
  zeichneZugliste($('zugliste2'), analyse.plies, analyse.jetzt - 1, (i) => { analyse.jetzt = i + 1; zeichne2(); });
  setzeBalken('evalweiss2', analyse.cps[analyse.jetzt]);
  let t = infoText();
  if (p) {
    t += `<hr style="border-color:var(--rand)">${chip(p.stufe)} <b>${de(p.san)}</b> ist ${SATZ[p.stufe]}`;
    if (p.stufe !== 'Bester' && p.best) { const b = new Chess(p.fenVor).move({ from: p.best.slice(0, 2), to: p.best.slice(2, 4), promotion: p.best[4] }); t += `<div class="leise">−${Math.round(p.verlust)} % Gewinnchance. Besser war ${de(b.san)}.</div>`; }
  }
  $('a-info').innerHTML = t;
}
const geheZu = (n) => { analyse.jetzt = Math.max(0, Math.min(analyse.fens.length - 1, n)); zeichne2(); };
$('a-anfang').onclick = () => geheZu(0); $('a-zurueck').onclick = () => geheZu(analyse.jetzt - 1);
$('a-vor').onclick = () => geheZu(analyse.jetzt + 1); $('a-ende').onclick = () => geheZu(analyse.fens.length - 1);
$('a-drehen').onclick = () => { analyse.gedreht = !analyse.gedreht; zeichne2(); };
$('neue-analyse').onclick = () => { $('analysebereich').hidden = true; $('pgnbox').hidden = false; };
document.addEventListener('keydown', (e) => { if (!$('analyse').hidden && !$('analysebereich').hidden) { if (e.key === 'ArrowRight') $('a-vor').click(); if (e.key === 'ArrowLeft') $('a-zurueck').click(); } });

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__sc = { spiel, analyse, engine, STUFEN };   // zum Testen im Browser