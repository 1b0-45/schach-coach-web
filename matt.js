/* Gewonnene Stellungen zu Ende spielen: mattsetzen, ohne patt zu setzen.
   Hier stehen nur die Regeln (wie matttraining.py im Windows-Programm). Gezeichnet wird in app.js. */
import { Chess } from './lib/chess.js';

export const SITZT_AB = 3;      // so viele saubere Siege hintereinander, dann gilt eine Übung als gekonnt
export const PRUEFFRAGE = 'Frag dich vor jedem ruhigen Zug: Hat der König danach noch ein Feld? Wenn nicht, muss dein Zug Schach sein.';
export const HOECHSTENS = { dame: 10, turm: 16 };   // so viele Züge braucht man bei bestem Spiel höchstens
export const ARTEN = {
  dame: { name: 'Dame und König', text: 'Der häufigste Gewinn, und die häufigste Pattfalle.', figuren: ['q'],
    idee: 'Stell die Dame einen Springerzug vom König weg und folge ihm so, bis er am Rand steht. Steht er in der Ecke, ist genau dieser Abstand patt: Lass ihm dort zwei Felder und hol zuerst deinen König.' },
  tuerme: { name: 'Zwei Türme', text: 'Die Treppe: Reihe für Reihe.', figuren: ['r', 'r'],
    idee: 'Ein Turm sperrt eine Reihe, der andere gibt auf der nächsten Schach. Kommt der König einem Turm zu nahe, zieh ihn auf derselben Reihe weit weg.' },
  damen: { name: 'Viele Damen', text: 'Mit viel Material ist Patt am nächsten.', figuren: ['q', 'q', 'q'],
    idee: 'Mit mehreren Damen sperrst du schnell alle Felder. Such zuerst Züge mit Schach: Ein Schach kann nie patt sein.' },
  turm: { name: 'Turm und König', text: 'Die längste Übung.', figuren: ['r'],
    idee: 'Der Turm sperrt den König in einen Kasten, dein König hilft, ihn kleiner zu machen. Stehen sich die Könige direkt gegenüber, gib mit dem Turm Schach. Passt gerade nichts, mach einen Wartezug mit dem Turm.' },
};
const DEINE = { p: 'deinen Bauern', n: 'deinen Springer', b: 'deinen Läufer', r: 'deinen Turm', q: 'deine Dame' };
export const figurName = (typ) => DEINE[typ] || 'deine letzte Figur';
const andere = (farbe) => (farbe === 'w' ? 'b' : 'w');
const LINIEN = 'abcdefgh';

/** Züge, nach denen die Prüfung zutrifft. */
function zuegeMit(c, pruefung) {
  return c.moves().filter((san) => { c.move(san); const ja = pruefung(c); c.undo(); return ja; });
}
export const mattzuege = (c) => c.moves().filter((san) => san.endsWith('#'));
export const pattzuege = (c) => zuegeMit(c, (x) => x.isStalemate());

/** Der König, der gerade am Zug ist, und alle Felder um ihn herum. */
export function koenigsfelder(c) {
  const farbe = c.turn();
  const feld = c.board().flat().find((p) => p && p.type === 'k' && p.color === farbe).square;
  const x = LINIEN.indexOf(feld[0]); const y = +feld[1]; const felder = [feld];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    if ((dx || dy) && LINIEN[x + dx] && y + dy >= 1 && y + dy <= 8) felder.push(LINIEN[x + dx] + (y + dy));
  }
  return felder;
}

function fenAus(belegung, amZug) {
  const reihen = [];
  for (let y = 8; y >= 1; y--) {
    let s = ''; let leer = 0;
    for (const l of LINIEN) {
      const p = belegung[l + y];
      if (p) { s += (leer || '') + p; leer = 0; } else leer++;
    }
    reihen.push(s + (leer || ''));
  }
  return `${reihen.join('/')} ${amZug} - - 0 1`;
}

/** Eine neue, gewonnene Stellung. Du bist am Zug, mal mit Weiß, mal mit Schwarz. */
export function stellung(art, zufall = Math.random) {
  const ich = zufall() < 0.5 ? 'w' : 'b'; const er = andere(ich);
  const zeichen = (typ, farbe) => (farbe === 'w' ? typ.toUpperCase() : typ);
  for (;;) {
    const felder = new Set();
    while (felder.size < 2 + ARTEN[art].figuren.length) felder.add(LINIEN[Math.floor(zufall() * 8)] + (1 + Math.floor(zufall() * 8)));
    const [meinKoenig, seinKoenig, ...rest] = felder;
    const belegung = { [meinKoenig]: zeichen('k', ich), [seinKoenig]: zeichen('k', er) };
    rest.forEach((f, i) => { belegung[f] = zeichen(ARTEN[art].figuren[i], ich); });
    const c = new Chess(fenAus(belegung, ich));
    if (c.isAttacked(seinKoenig, ich)) continue;              // er stünde im Schach, obwohl du am Zug bist
    if (rest.some((f) => c.isAttacked(f, er))) continue;      // keine Figur steht schon zum Schlagen bereit
    if (mattzuege(c).length) continue;
    if (art === 'damen' && pattzuege(c).length < 3) continue; // viele Damen: Es geht um die Falle, also muss sie da sein
    return c;
  }
}

const zurMitte = (feld) => Math.max(Math.abs(2 * LINIEN.indexOf(feld[0]) - 7), Math.abs(2 * (+feld[1] - 1) - 7));   // 1 = Mitte, 7 = Rand

/** Der Zug des Verteidigers: schlagen, was hängt, sonst Matt vermeiden, Pattfallen stellen und zur Mitte laufen. */
export function verteidige(c, zufall = Math.random) {
  let bester = null; let hoechster = -Infinity;
  for (const zug of c.moves({ verbose: true })) {
    let punkte = zufall() - 8 * zurMitte(zug.to);
    if (zug.captured) punkte += 1000 + 100 * 'pnbrq'.indexOf(zug.captured);
    c.move(zug.san);
    if (c.isInsufficientMaterial() || c.isThreefoldRepetition()) punkte += 3000;
    if (mattzuege(c).length) punkte -= 500;
    punkte += 12 * Math.min(5, pattzuege(c).length);
    c.undo();
    if (punkte > hoechster) { hoechster = punkte; bester = zug; }
  }
  return bester;
}

/** 'matt', 'patt', 'material', 'wiederholung', '50' oder null (es geht weiter). */
export function urteil(c) {
  if (c.isCheckmate()) return 'matt';
  if (c.isStalemate()) return 'patt';
  if (c.isInsufficientMaterial()) return 'material';
  if (c.isThreefoldRepetition()) return 'wiederholung';
  return c.isDrawByFiftyMoves() ? '50' : null;
}

/** Warum war das patt, und was wäre gegangen? fenVor ist die Stellung vor deinem Zug, danach die Stellung nach ihm. */
export function erklaerePatt(fenVor, danach, deutsch = (s) => s) {
  const vor = new Chess(fenVor); const matt = mattzuege(vor);
  return `Patt, also nur Remis. Der König auf ${koenigsfelder(danach)[0]} steht nicht im Schach, hat aber kein Feld mehr. `
    + (matt.length ? `${deutsch(matt[0])} wäre sofort matt gewesen.`
      : `${vor.moves().length - pattzuege(vor).length} andere Züge hätten ihm noch ein Feld gelassen.`);
}
export const erklaereRemis = (art, geschlagen) => ({
  material: `Der König hat ${figurName(geschlagen)} geschlagen, jetzt reicht dein Material nicht mehr zum Matt. Schau vor jedem Zug, ob der König die Figur erreicht und ob sie gedeckt ist.`,
  wiederholung: 'Dreimal dieselbe Stellung, also Remis. Du brauchst einen Plan, der den König enger einsperrt.',
  50: '50 Züge ohne Schlagen, also Remis.',
}[art]);

/** Trägt ein Ergebnis in den Lernstand ein und gibt den neuen Stand der Übung zurück. */
export function verbuche(stand, art, ausgang, zuege, hilfe) {
  const s = { versuche: 0, patt: 0, reihe: 0, rekord: null, ...stand[art] };
  const sauber = ausgang === 'matt' && !hilfe;
  s.versuche++; if (ausgang === 'patt') s.patt++;
  s.reihe = sauber ? s.reihe + 1 : 0;
  if (sauber && (s.rekord == null || zuege < s.rekord)) s.rekord = zuege;
  stand[art] = s;
  return s;
}
/** Welche Übung als Nächstes: die erste, die noch nicht sitzt, sonst die am wenigsten geübte. */
export function vorschlag(stand) {
  const arten = Object.keys(ARTEN);
  return arten.find((a) => !(stand[a] && stand[a].reihe >= SITZT_AB))
    || arten.reduce((a, b) => (stand[b].versuche < stand[a].versuche ? b : a));
}
