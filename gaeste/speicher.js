// Eigene Liste auf diesem Gerät (localStorage), ohne Anmeldung und ohne Server.
// Stellt der App dieselbe Schnittstelle bereit wie die Fassung bei Claude (window.claude.use('db')).
(() => {
  const KEY = 'forsthof-gaeste-1', PARTS = ['gaeste', 'sperren', 'zimmer'];
  const FOREVER = '9999-12-31', DAY = /^\d{4}-\d\d-\d\d$/;
  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const fresh = () => ({
    gaeste: {}, zimmer: {},
    // Diese beiden Zimmer sind von Anfang an gesperrt
    sperren: Object.fromEntries(['r-og-hof-l', 'r-og-hof-r'].map(room => [room + '-dauer', { room, from: '2026-12-27', to: FOREVER, note: '' }]))
  });
  // Liest immer den gespeicherten Stand, damit zwei offene Fenster sich nichts überschreiben
  function load() {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return fresh();
    const x = JSON.parse(raw);
    return Object.fromEntries(PARTS.map(p => [p, isObj(x[p]) ? x[p] : {}]));
  }
  const watchers = [];
  const tell = () => { const s = load(); for (const w of watchers) w.next(snap(s, w.part)); };
  const snap = (s, part) => ({ metadata: { fromCache: false }, docs: Object.entries(s[part]).map(([id, d]) => ({ id, data: () => d })) });
  function save(s) {
    try { localStorage.setItem(KEY, JSON.stringify(s)); }
    catch (e) { throw { code: e.name === 'QuotaExceededError' ? 'quota_exceeded' : 'unavailable' }; }
    tell();
  }
  const change = async f => { const s = load(); f(s); save(s); };
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(36).padStart(2, '0')).join('');
  const db = { collection: part => ({
    doc: (id = newId()) => ({
      id,
      set: d => change(s => { s[part][id] = d; }),
      update: d => change(s => { if (!s[part][id]) throw { code: 'invalid_argument' }; s[part][id] = { ...s[part][id], ...d }; }),
      delete: () => change(s => { delete s[part][id]; })
    }),
    onSnapshot: (next, error) => {
      watchers.push({ part, next });
      queueMicrotask(() => { let s; try { s = snap(load(), part); } catch (e) { return error?.(e); } next(s); });
    }
  }) };
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) tell(); });
  window.claude = { use: async () => { load(); return db; } };

  // Nur gültige Einträge aus einer Sicherungsdatei übernehmen
  function parse(text) {
    const x = JSON.parse(text);
    if (x?.app !== 'forsthof-gaeste' || !PARTS.every(p => isObj(x[p]))) throw new Error('fremde Datei');
    const span = d => isObj(d) && DAY.test(d.from) && DAY.test(d.to);
    const pick = (o, f) => Object.fromEntries(Object.entries(o).filter(([, d]) => f(d)));
    return { gaeste: pick(x.gaeste, span), sperren: pick(x.sperren, d => span(d) && typeof d.room === 'string'), zimmer: pick(x.zimmer, isObj) };
  }

  addEventListener('DOMContentLoaded', () => {
    const $ = id => document.getElementById(id), note = t => { $('b-msg').textContent = t; };
    const count = s => { const n = Object.keys(s.gaeste).length; return n === 1 ? '1 Gast' : n + ' Gäste'; };
    let waiting = null, before = null;
    const ask = on => { $('b-ask').hidden = !on; if (!on) waiting = null; };

    $('b-save').onclick = async () => {
      const s = load(), d = new Date(), two = n => String(n).padStart(2, '0');
      const name = `Forsthof-Gaeste-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`;
      const file = new File([JSON.stringify({ app: 'forsthof-gaeste', version: 1, ...s }, null, 1)], name, { type: 'application/json' });
      // Am Handy das Teilen-Menü, sonst ein normaler Download
      if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return note(`Gesichert: ${count(s)}.`); }
        catch (e) { if (e.name === 'AbortError') return note('Nicht gesichert.'); }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      note(`Heruntergeladen: ${count(s)}.`);
    };
    $('b-load').onclick = () => $('b-file').click();
    $('b-file').onchange = async () => {
      const f = $('b-file').files[0]; $('msg').hidden = true; $('b-file').value = ''; $('b-undo').hidden = true; ask(false); note('');
      if (!f) return;
      try { waiting = parse(await f.text()); } catch { return note('Diese Datei ist keine Sicherung der Gästeliste.'); }
      $('b-q').textContent = `Die Datei enthält ${count(waiting)}. Sie ersetzt die Liste auf diesem Gerät (${count(load())}).`;
      ask(true); $('b-yes').focus();
    };
    $('b-no').onclick = () => ask(false);
    $('b-yes').onclick = () => {
      const old = load();
      try { save(waiting); before = old; note(`${count(waiting)} geladen.`); $('b-undo').hidden = false; } catch { note('Die Liste konnte nicht gespeichert werden.'); }
      ask(false);
    };
    $('b-undo').onclick = () => { try { save(before); note('Die vorherige Liste ist wieder da.'); $('b-undo').hidden = true; } catch { note('Das hat nicht geklappt.'); } };
  });
  navigator.storage?.persist?.().catch(() => {});
})();
