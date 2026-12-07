// Servidor de sincronización de MyGym. Portable: recibe el almacén (kv) y tweetnacl.
// 'boot' identifica el almacén: si se pierde (reinicio sin disco), cambia y las apps vuelven a subir sus datos.
// kv: { get(key)->Promise<any|null>, set(key,val)->Promise, delete(key)->Promise }
const enc = new TextEncoder();
const unb = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { ...CORS, 'content-type': 'application/json' } });
const bad = (m, st = 400) => json({ ok: false, error: m }, st);
const okId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{4,16}$/.test(s);

export function makeHandler({ kv, nacl, now = () => Date.now() }) {
  const verify = (arr, sig, pk) => { try { return nacl.sign.detached.verify(enc.encode(JSON.stringify(arr)), unb(sig), unb(pk)); } catch (e) { return false; } };
  // Clave pública del gimnasio: se registra la primera vez, y solo si el id coincide con su inicio.
  async function gymPk(g, pk) {
    const have = await kv.get(['gym', g]);
    if (have) return have;
    if (!pk || typeof pk !== 'string' || pk.slice(0, 8) !== g) return null;
    await kv.set(['gym', g], pk); return pk;
  }
  const fresh = (ts) => Number.isFinite(ts) && Math.abs(now() / 60000 - ts) < 10;
  async function ownerAuth(b, what, extra = []) {
    if (!okId(b.g)) return null; const pk = await gymPk(b.g, b.pk); if (!pk) return null;
    if (!fresh(b.ts)) return null; return verify([what, b.g, b.ts, ...extra], b.sig, pk) ? pk : null;
  }
  async function body(req) { const t = await req.text(); if (t.length > 200000) throw new Error('grande'); return JSON.parse(t || '{}'); }

  return async function handle(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, '');
    try {
      if (path === '/api/ping') return json({ ok: true, t: now(), boot: await kv.get(['boot']) });

      // WOD: publicar (dueño firma; entrenador con pase firmado por el dueño)
      if (path === '/api/wod' && req.method === 'POST') {
        const b = await body(req); if (!okId(b.g)) return bad('gimnasio'); if (typeof b.tx !== 'string' || !b.tx || b.tx.length > 1200) return bad('texto');
        const d = Number(b.d), ts = Number(b.ts); if (!Number.isFinite(d)) return bad('dia');
        if (b.sc === 'g') {
          const pk = await ownerAuth(b, 'wod', [d, b.tx]); if (!pk) return bad('firma', 401);
          await kv.set(['wod', b.g, 'g'], { tx: b.tx, d, a: String(b.a || '').slice(0, 40), ts }); return json({ ok: true });
        }
        if (b.sc === 't') {
          const pk = await gymPk(b.g, null); if (!pk) return bad('gimnasio desconocido', 404);
          const p = String(b.pass || '').trim().split('.'); if (p.length !== 3 || p[0] !== 'CG1E') return bad('pase', 401);
          let arr; try { arr = JSON.parse(new TextDecoder().decode(unb(p[1]))); if (!nacl.sign.detached.verify(unb(p[1]), unb(p[2]), unb(pk))) throw 0; } catch (e) { return bad('pase', 401); }
          if (arr[0] !== 'e' || arr[1] !== b.g) return bad('pase', 401);
          await kv.set(['wod', b.g, 't', arr[2]], { tx: b.tx, d, a: String(arr[3] || '').slice(0, 40), ts }); return json({ ok: true });
        }
        return bad('alcance');
      }
      if (path === '/api/wod' && req.method === 'GET') {
        const g = url.searchParams.get('g'); if (!okId(g)) return bad('gimnasio');
        const tr = url.searchParams.get('tr');
        const out = { ok: true, g: await kv.get(['wod', g, 'g']), t: tr ? await kv.get(['wod', g, 't', tr]) : null };
        return json(out);
      }

      // Fotos: el socio la envía con su tarjeta firmada como prueba
      if (path === '/api/photo' && req.method === 'POST') {
        const b = await body(req); if (!okId(b.g) || !okId(b.m)) return bad('datos'); if (typeof b.ph !== 'string' || b.ph.length > 900) return bad('foto');
        const pk = await gymPk(b.g, null); if (!pk) return bad('gimnasio desconocido', 404);
        const p = String(b.card || '').trim().split('.'); if (p.length !== 3 || p[0] !== 'CG1M') return bad('tarjeta', 401);
        let arr; try { if (!nacl.sign.detached.verify(unb(p[1]), unb(p[2]), unb(pk))) throw 0; arr = JSON.parse(new TextDecoder().decode(unb(p[1]))); } catch (e) { return bad('tarjeta', 401); }
        if (arr[1] !== b.g || arr[3] !== b.m) return bad('tarjeta', 401);
        await kv.set(['photo', b.g, b.m], { ph: b.ph, ts: now() });
        const idx = (await kv.get(['photoidx', b.g])) || []; if (!idx.includes(b.m) && idx.length < 500) { idx.push(b.m); await kv.set(['photoidx', b.g], idx); }
        return json({ ok: true });
      }
      // Bandeja del dueño: devuelve y borra las fotos pendientes
      if (path === '/api/inbox' && req.method === 'POST') {
        const b = await body(req); if (!await ownerAuth(b, 'inbox')) return bad('firma', 401);
        const idx = (await kv.get(['photoidx', b.g])) || [], out = [], keep = [];
        for (const m of idx) { const v = await kv.get(['photo', b.g, m]); if (v) { out.push({ m, ph: v.ph }); await kv.delete(['photo', b.g, m]); } }
        await kv.set(['photoidx', b.g], keep); return json({ ok: true, photos: out });
      }

      // Tarjetas renovadas: el dueño las sube y el socio las descarga
      if (path === '/api/cards' && req.method === 'POST') {
        const b = await body(req); if (!await ownerAuth(b, 'cards')) return bad('firma', 401);
        if (!Array.isArray(b.cards) || b.cards.length > 60) return bad('tarjetas');
        for (const c of b.cards) { if (!okId(c.m) || typeof c.tok !== 'string' || c.tok.length > 3500) continue; await kv.set(['card', b.g, c.m], c.tok); }
        return json({ ok: true, n: b.cards.length });
      }
      if (path === '/api/card' && req.method === 'GET') {
        const g = url.searchParams.get('g'), m = url.searchParams.get('m'); if (!okId(g) || !okId(m)) return bad('datos');
        return json({ ok: true, tok: await kv.get(['card', g, m]) });
      }
      return bad('no existe', 404);
    } catch (e) { return bad('error', 400); }
  };
}
