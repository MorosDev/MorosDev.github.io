import { kvDe } from '../../lib/playlists.js';

// POST https://onixmusic.pages.dev/api/voz   { texto, voz? }  →  audio/wav (la frase de Rolo dicha)
// GET  https://onixmusic.pages.dev/api/voz?muestra=Puck       →  audio/wav de muestra (guardada, no gasta cuota)
// GET  https://onixmusic.pages.dev/api/voz                     →  cómo está configurado
//
// La VOZ de Rolo, el DJ de Ónix: Gemini convierte la frase en audio (texto a voz). La app la pide en cuanto sabe qué
// va a decir Rolo (mientras suena el bloque anterior) y la guarda; si no llega a tiempo, Rolo lo dice solo escrito.
// Usa la misma llave que /api/rolo (GEMINI_API_KEY). Opcional: GEMINI_VOZ (la voz por defecto) y GEMINI_MODELOS_VOZ.
// Las voces se escuchan en /rolo/voces.html. Nunca le habla a YouTube y no guarda las frases.

const MODELOS = 'gemini-2.5-flash-preview-tts,gemini-2.5-pro-preview-tts';
const VOZ = 'Zubenelgenubi';
const POR_DIA = 150;
const MAX_TEXTO = 260;
// Cómo debe sonar (Gemini sigue estas indicaciones en lenguaje normal).
const ESTILO = 'Lee el siguiente texto en español de México, como un DJ cuate que te está poniendo música: relajado, ' +
  'cálido, con buen humor y natural, a buen ritmo, sin sonar a locutor de radio ni a anuncio. Lee solo el texto, sin ' +
  'agregar nada:\n\n';
const MUESTRA = 'Arrancamos con Natanael Cano, que oíste ayer. Luego te dejo a Eslabon Armado, que es nueva para ti.';
export const VOCES = [
  'Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus',
  'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar',
  'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbill', 'Sadaltager', 'Sulafat',
];

function json(cuerpo, estado = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function variable(env, nombre) {
  if (!env) return null;
  if (env[nombre] != null) return String(env[nombre]).trim();
  const k = Object.keys(env).find((x) => x.trim().toUpperCase() === nombre);
  return k ? String(env[k]).trim() : null;
}

const modelos = (env) => (variable(env, 'GEMINI_MODELOS_VOZ') || MODELOS).split(',').map((m) => m.trim()).filter(Boolean);
const vozDe = (env, pedida) => {
  const v = String(pedida || '').trim();
  return VOCES.includes(v) ? v : (VOCES.includes(variable(env, 'GEMINI_VOZ')) ? variable(env, 'GEMINI_VOZ') : VOZ);
};

async function resumen(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}

function hastaManana() {
  const ahora = new Date();
  const corte = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate(), 8, 5));
  if (corte <= ahora) corte.setUTCDate(corte.getUTCDate() + 1);
  return Math.max(60, Math.round((corte - ahora) / 1000));
}

/** PCM de 16 bits (lo que da Gemini) → WAV que cualquier reproductor entiende. */
function wav(pcm, rate, canales = 1) {
  const h = new DataView(new ArrayBuffer(44));
  const escribir = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
  escribir(0, 'RIFF');
  h.setUint32(4, 36 + pcm.length, true);
  escribir(8, 'WAVE');
  escribir(12, 'fmt ');
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true);
  h.setUint16(22, canales, true);
  h.setUint32(24, rate, true);
  h.setUint32(28, rate * canales * 2, true);
  h.setUint16(32, canales * 2, true);
  h.setUint16(34, 16, true);
  escribir(36, 'data');
  h.setUint32(40, pcm.length, true);
  const salida = new Uint8Array(44 + pcm.length);
  salida.set(new Uint8Array(h.buffer), 0);
  salida.set(pcm, 44);
  return salida;
}

function base64ABytes(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

async function decir(env, kv, texto, voz) {
  const llave = variable(env, 'GEMINI_API_KEY');
  if (!llave) return { error: 'Falta GEMINI_API_KEY', intentos: [] };
  const intentos = [];
  const inicio = Date.now();
  for (const modelo of modelos(env)) {
    if (kv && (await kv.get(`rolo:agotado:${modelo}`))) { intentos.push(`${modelo}: sin cuota por ahora`); continue; }
    const t0 = Date.now();
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': llave },
        body: JSON.stringify({
          contents: [{ parts: [{ text: ESTILO + texto }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voz } } },
          },
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (!r.ok) {
        const cuerpo = await r.text();
        let msg = '';
        try { msg = JSON.parse(cuerpo)?.error?.message || ''; } catch (e) { /* nada */ }
        intentos.push(`${modelo}: respondió ${r.status}${msg ? ': ' + msg.slice(0, 160) : ''} (${Date.now() - t0} ms)`);
        if (r.status === 429 && kv) {
          const delDia = /PerDay|per day|daily/i.test(cuerpo);
          await kv.put(`rolo:agotado:${modelo}`, '1', { expirationTtl: delDia ? hastaManana() : 60 }).catch(() => {});
        }
        continue;
      }
      const j = await r.json();
      const parte = (j?.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
      if (!parte) { intentos.push(`${modelo}: sin audio (${j?.candidates?.[0]?.finishReason || 'sin motivo'})`); continue; }
      const tipo = String(parte.inlineData.mimeType || '');
      const rate = Number((tipo.match(/rate=(\d+)/) || [])[1]) || 24000;
      const pcm = base64ABytes(parte.inlineData.data);
      return { audio: wav(pcm, rate), por: modelo, ms: Date.now() - inicio, intentos };
    } catch (e) {
      intentos.push(`${modelo}: ${e?.name === 'TimeoutError' ? 'tardó más de 25 s' : (e?.message || e)} (${Date.now() - t0} ms)`);
    }
  }
  return { error: 'Gemini no dio la voz', intentos };
}

function comoAudio(res, voz) {
  return new Response(res.audio, {
    headers: {
      'content-type': 'audio/wav',
      'cache-control': 'no-store',
      'x-onix-por': `${res.por} · ${voz} · ${res.ms} ms`,
    },
  });
}

export async function onRequestPost({ request, env }) {
  let d = null;
  try { d = JSON.parse(await request.text()); } catch (e) { /* nada */ }
  const texto = String(d?.texto ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, MAX_TEXTO);
  if (!texto) return json({ ok: false, error: 'Falta el texto' }, 400);
  const kv = kvDe(env);
  if (kv) {
    const ip = request.headers.get('cf-connecting-ip') || '';
    const clave = `rolov:${(await resumen('onix-rolo-voz|' + ip)).slice(0, 20)}:${new Date().toISOString().slice(0, 10)}`;
    const van = Number(await kv.get(clave)) || 0;
    if (van >= POR_DIA) return json({ ok: false, error: 'Ya van muchas voces de esta red hoy' }, 429);
    await kv.put(clave, String(van + 1), { expirationTtl: 2 * 86400 });
  }
  const voz = vozDe(env, d?.voz);
  const res = await decir(env, kv, texto, voz);
  if (!res.audio) {
    console.log('Rolo sin voz:', JSON.stringify(res.intentos));
    return json({ ok: false, error: res.error, intentos: res.intentos }, 503);
  }
  return comoAudio(res, voz);
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const kv = kvDe(env);
  const pedida = url.searchParams.get('muestra');
  if (pedida) {
    if (!VOCES.includes(pedida)) return json({ ok: false, error: 'Esa voz no existe' }, 404);
    // Cada muestra se pide a Gemini UNA vez y se guarda (escucharlas otra vez no gasta cuota).
    const clave = `voz:muestra:v1:${pedida}`;
    const guardada = kv ? await kv.get(clave, 'arrayBuffer') : null;
    if (guardada) return new Response(guardada, { headers: { 'content-type': 'audio/wav', 'cache-control': 'public, max-age=86400' } });
    const res = await decir(env, kv, MUESTRA, pedida);
    if (!res.audio) return json({ ok: false, error: res.error, intentos: res.intentos }, 503);
    if (kv) await kv.put(clave, res.audio).catch(() => {});
    return comoAudio(res, pedida);
  }
  return json({
    llave: !!variable(env, 'GEMINI_API_KEY'),
    voz: vozDe(env, null),
    modelos: modelos(env),
    voces: VOCES,
    escuchar: url.origin + '/rolo/voces.html',
  });
}
