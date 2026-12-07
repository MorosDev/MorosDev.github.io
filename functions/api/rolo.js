import { kvDe } from '../../lib/playlists.js';
import {
  INSTRUCCIONES_ENTENDER, INSTRUCCIONES_ELEGIR, pedidoEntender, pedidoElegir, revisarEntender, revisarElegir, sacarJson,
} from '../../lib/rolo.js';

// POST https://onixmusic.pages.dev/api/rolo  →  { ok, por, ms, r }
// GET  https://onixmusic.pages.dev/api/rolo              →  cómo está configurado (sin secretos)
// GET  https://onixmusic.pages.dev/api/rolo?probar=1     →  prueba real con 4 canciones de ejemplo
//
// La IA de Rolo, el DJ de Ónix (ver lib/rolo.js). Dos pasos:
//   "entender": qué quiere la persona que le pidió algo (tipo, estilos, cuántas nuevas, ≤ 3 búsquedas).
//   "elegir":   de las candidatas que manda la app, cuáles van y en qué orden + nombre del bloque + lo que dice Rolo.
// Orden: Gemini (los modelos de la lista, en orden) → IA de Cloudflare → 503 (la app arma el bloque sola).
//
// Lo que se configura en Cloudflare (Pages → onixmusic → Settings):
//   GEMINI_API_KEY (Secret)                         la llave de Google AI Studio. NUNCA en la app.
//   Binding de Workers AI llamado AI                el respaldo.
//   GEMINI_MODELOS_ENTENDER / _PEDIDO / _AUTO       (opcional) modelos separados por coma, en orden.
//   CF_MODELO                                       (opcional) modelo de Workers AI.
//
// Este servidor NUNCA le habla a YouTube y no guarda lo que se pide: solo cuántos pedidos van al día por red (la IP
// revuelta, 2 días) y qué modelo se quedó sin cuota.

const MAX_BYTES = 128 * 1024;
const POR_DIA = 120;
const MAX_CANDIDATAS = 160;
const MODELOS = {
  entender: 'gemini-flash-lite-latest,gemini-flash-latest',
  pedido: 'gemini-flash-latest,gemini-flash-lite-latest',
  auto: 'gemini-flash-lite-latest,gemini-flash-latest',
};
const CF_MODELO = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
// Cuánto puede tardar todo (ms). La app espera un poco más que esto.
const TIEMPO = { entender: 15000, pedido: 35000, auto: 25000 };

function json(cuerpo, estado = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** Una variable de Cloudflare aunque su nombre haya quedado con espacios o minúsculas. */
function variable(env, nombre) {
  if (!env) return null;
  if (env[nombre] != null) return String(env[nombre]).trim();
  const k = Object.keys(env).find((x) => x.trim().toUpperCase() === nombre);
  return k ? String(env[k]).trim() : null;
}

function ia(env) {
  if (!env) return null;
  if (env.AI && typeof env.AI.run === 'function') return env.AI;
  const k = Object.keys(env).find((x) => x.trim().toUpperCase() === 'AI');
  return k && typeof env[k]?.run === 'function' ? env[k] : null;
}

const modelos = (env, uso) => (variable(env, `GEMINI_MODELOS_${uso.toUpperCase()}`) || MODELOS[uso])
  .split(',').map((m) => m.trim()).filter(Boolean);

async function resumen(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Segundos hasta la medianoche del Pacífico (cuando Google reinicia la cuota del día): ~08:00 UTC. */
function hastaManana() {
  const ahora = new Date();
  const corte = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate(), 8, 5));
  if (corte <= ahora) corte.setUTCDate(corte.getUTCDate() + 1);
  return Math.max(60, Math.round((corte - ahora) / 1000));
}

class Fallo extends Error {
  constructor(mensaje, estado = 0, cuerpo = '') {
    super(mensaje);
    this.estado = estado;
    this.cuerpo = cuerpo;
  }
}

async function gemini(llave, modelo, sistema, usuario, ms) {
  let r;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': llave },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sistema }] },
        contents: [{ role: 'user', parts: [{ text: usuario }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(ms),
    });
  } catch (e) {
    throw new Fallo(e?.name === 'TimeoutError' ? `tardó más de ${Math.round(ms / 1000)} s` : `sin conexión (${e?.message || e})`);
  }
  if (!r.ok) {
    const cuerpo = await r.text();
    let msg = '';
    try { msg = JSON.parse(cuerpo)?.error?.message || ''; } catch (e) { /* nada */ }
    throw new Fallo(`respondió ${r.status}${msg ? ': ' + msg.slice(0, 160) : ''}`, r.status, cuerpo);
  }
  const j = await r.json();
  const partes = j?.candidates?.[0]?.content?.parts || [];
  const t = partes.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
  if (!t) throw new Fallo(`respuesta vacía (${j?.candidates?.[0]?.finishReason || j?.promptFeedback?.blockReason || 'sin motivo'})`);
  return t;
}

async function cloudflare(ai, modelo, sistema, usuario, ms) {
  let reloj;
  const tarde = new Promise((_, no) => { reloj = setTimeout(() => no(new Fallo(`tardó más de ${Math.round(ms / 1000)} s`)), ms); });
  try {
    const r = await Promise.race([
      ai.run(modelo, { messages: [{ role: 'system', content: sistema }, { role: 'user', content: usuario }], max_tokens: 2048 }),
      tarde,
    ]);
    if (typeof r === 'string') return r;
    if (r?.response != null) return r.response;
    const c = r?.choices?.[0]?.message?.content;
    if (c) return c;
    throw new Fallo('respuesta vacía');
  } catch (e) {
    throw e instanceof Fallo ? e : new Fallo(String(e?.message || e).slice(0, 160));
  } finally {
    clearTimeout(reloj);
  }
}

/**
 * Pregunta en orden hasta que alguien conteste algo que pase la revisión. Un modelo sin cuota del día se salta hasta
 * mañana; sin cuota del minuto, 1 minuto.
 */
async function preguntar(env, kv, uso, sistema, usuario, revisar) {
  const inicio = Date.now();
  const limite = inicio + TIEMPO[uso];
  const intentos = [];
  const llave = variable(env, 'GEMINI_API_KEY');
  const lista = llave ? modelos(env, uso) : [];
  const cf = ia(env);
  if (!llave) intentos.push('Gemini: falta GEMINI_API_KEY');
  const pasos = lista.map((m) => ({ de: 'gemini', modelo: m }));
  if (cf) pasos.push({ de: 'cloudflare', modelo: variable(env, 'CF_MODELO') || CF_MODELO });
  else intentos.push('Cloudflare: falta el binding AI');

  for (let i = 0; i < pasos.length; i++) {
    const p = pasos[i];
    const quedan = limite - Date.now();
    if (quedan < 3000) { intentos.push(`${p.modelo}: ya no hubo tiempo`); continue; }
    if (p.de === 'gemini' && kv && (await kv.get(`rolo:agotado:${p.modelo}`))) {
      intentos.push(`${p.modelo}: sin cuota por ahora`);
      continue;
    }
    // El primero no se come todo el tiempo: deja algo para el respaldo.
    const faltan = pasos.length - i - 1;
    const ms = faltan > 0 ? Math.max(3000, Math.round(quedan * 0.65)) : quedan;
    const t0 = Date.now();
    try {
      const crudo = p.de === 'gemini'
        ? await gemini(llave, p.modelo, sistema, usuario, ms)
        : await cloudflare(cf, p.modelo, sistema, usuario, ms);
      const r = revisar(sacarJson(crudo));
      if (!r) throw new Fallo('contestó algo que no sirve');
      return { r, por: `${p.de === 'gemini' ? 'Gemini' : 'Cloudflare'} · ${p.modelo}`, ms: Date.now() - inicio, intentos };
    } catch (e) {
      intentos.push(`${p.modelo}: ${e?.message || e} (${Date.now() - t0} ms)`);
      if (p.de === 'gemini' && e?.estado === 429 && kv) {
        const delDia = /PerDay|per day|daily/i.test(e.cuerpo || '');
        await kv.put(`rolo:agotado:${p.modelo}`, '1', { expirationTtl: delDia ? hastaManana() : 60 }).catch(() => {});
      }
    }
  }
  return { r: null, ms: Date.now() - inicio, intentos };
}

function revisarEntrada(d) {
  if (!d || typeof d !== 'object') return 'Pedido vacío o mal formado';
  if (d.paso === 'entender') {
    if (!String(d.texto ?? '').trim()) return 'Falta lo que pidió la persona';
    return null;
  }
  if (d.paso === 'elegir') {
    if (!Array.isArray(d.candidatas) || d.candidatas.length === 0) return 'Faltan las candidatas';
    if (d.candidatas.length > MAX_CANDIDATAS) return `Máximo ${MAX_CANDIDATAS} candidatas`;
    const claves = new Set();
    for (const c of d.candidatas) {
      const k = String(c?.c ?? '');
      if (!k || claves.has(k) || !String(c?.t ?? '').trim()) return 'Candidata mal formada';
      claves.add(k);
    }
    return null;
  }
  return 'paso debe ser "entender" o "elegir"';
}

async function atender(env, request, d) {
  const error = revisarEntrada(d);
  if (error) return json({ ok: false, error }, 400);

  // Límite al día por red (la IP solo entra revuelta y se olvida en 2 días).
  const kv = kvDe(env);
  if (kv) {
    const ip = request.headers.get('cf-connecting-ip') || '';
    const clave = `rolo:${(await resumen('onix-rolo|' + ip)).slice(0, 20)}:${new Date().toISOString().slice(0, 10)}`;
    const van = Number(await kv.get(clave)) || 0;
    if (van >= POR_DIA) return json({ ok: false, error: 'Ya van muchos pedidos de esta red hoy' }, 429);
    await kv.put(clave, String(van + 1), { expirationTtl: 2 * 86400 });
  }

  const res = d.paso === 'entender'
    ? await preguntar(env, kv, 'entender', INSTRUCCIONES_ENTENDER, pedidoEntender(d), (r) => revisarEntender(r, d))
    : await preguntar(env, kv, d.modo === 'pedido' ? 'pedido' : 'auto', INSTRUCCIONES_ELEGIR, pedidoElegir(d), (r) => {
      const x = revisarElegir(r, d);
      // Menos de la mitad del mínimo (o de 5) no es un bloque: que lo arme la app.
      return x && x.orden.length >= Math.min(5, Math.ceil((Number(d.min) || 12) / 2)) ? x : null;
    });
  if (!res.r) {
    console.log('Rolo sin respuesta:', d.paso, JSON.stringify(res.intentos));
    return json({ ok: false, error: 'Ninguna IA contestó', ms: res.ms, intentos: res.intentos }, 503);
  }
  return json({ ok: true, por: res.por, ms: res.ms, intentos: res.intentos, r: res.r });
}

export async function onRequestPost({ request, env }) {
  const crudo = await request.text();
  if (crudo.length > MAX_BYTES) return json({ ok: false, error: 'Demasiado grande' }, 413);
  let d = null;
  try { d = JSON.parse(crudo); } catch (e) { /* nada */ }
  return atender(env, request, d);
}

// Una prueba con 4 canciones de ejemplo (para revisar que la llave y el respaldo funcionan, desde el navegador).
const PRUEBA = {
  paso: 'elegir',
  modo: 'pedido',
  encargo: 'algo para el gym',
  entendi: 'Algo con energía para el gym',
  min: 3,
  max: 4,
  nuevas: 0.25,
  ahora: 'martes, 19:40',
  candidatas: [
    { c: 'c1', t: 'Tusa', a: 'KAROL G', tuya: true, fav: true, veces: 46, hace: 120, estilos: ['reggaetón'], dur: 201 },
    { c: 'c2', t: 'AMG', a: 'Natanael Cano', tuya: true, veces: 12, hace: 1, estilos: ['corridos tumbados'], dur: 175 },
    { c: 'c3', t: 'Ella Baila Sola', a: 'Eslabon Armado', tuya: false, de: 'de la radio de Peso Pluma', estilos: ['corridos tumbados'], dur: 165 },
    { c: 'c4', t: 'Lo Que Siento', a: 'Cuco', tuya: true, veces: 3, hace: 30, brinca: true, estilos: ['indie', 'dream pop'], dur: 220 },
  ],
};

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if (url.searchParams.get('probar')) return atender(env, request, PRUEBA);
  const kv = kvDe(env);
  const agotados = [];
  if (kv) {
    for (const m of new Set([...modelos(env, 'entender'), ...modelos(env, 'pedido'), ...modelos(env, 'auto')])) {
      if (await kv.get(`rolo:agotado:${m}`)) agotados.push(m);
    }
  }
  return json({
    llave: !!variable(env, 'GEMINI_API_KEY'),
    cloudflare: !!ia(env),
    kv: !!kv,
    modelos: { entender: modelos(env, 'entender'), pedido: modelos(env, 'pedido'), auto: modelos(env, 'auto'), cloudflare: variable(env, 'CF_MODELO') || CF_MODELO },
    sin_cuota: agotados,
    probar: url.origin + url.pathname + '?probar=1',
  });
}
