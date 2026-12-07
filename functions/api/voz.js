import { kvDe } from '../../lib/playlists.js';

// POST https://onixmusic.pages.dev/api/voz   { texto, voz?, gemini? }  →  audio (la frase de Rolo dicha)
//   Orden: OpenAI (si hay OPENAI_API_KEY) → Gemini → Aura. openai = false / gemini = false los salta.
//   gemini = false: directo a la voz de Cloudflare (Aura); si no, Gemini primero y Aura de respaldo.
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
// Ya no se manda (gemini-3.8-flash-tts lo leía en voz alta); se queda por si se usa como instrucción de sistema.
const ESTILO = 'Lee el siguiente texto en español de México, como un DJ cuate que te está poniendo música: relajado, ' +
  'cálido, con buen humor y natural, a buen ritmo, sin sonar a locutor de radio ni a anuncio. Lee solo el texto, sin ' +
  'agregar nada:\n\n';
const MUESTRA = 'Arrancamos con Natanael Cano, que oíste ayer. Luego te dejo a Eslabon Armado, que es nueva para ti.';
// La voz de OpenAI (de paga con créditos de Moisés; secreto OPENAI_API_KEY). Opcional: OPENAI_VOZ, OPENAI_MODELO_VOZ.
// `instructions` NO se lee en voz alta (es aparte del texto): ahí va el estilo y el ritmo.
const OPENAI_MODELO = 'gpt-4o-mini-tts';
const OPENAI_VOZ = 'ash';
export const VOCES_OPENAI = ['ash', 'ballad', 'coral', 'echo', 'fable', 'onyx', 'nova', 'sage', 'shimmer', 'verse', 'alloy', 'marin', 'cedar'];
const OPENAI_ESTILO = 'Habla en español de México, como un DJ cuate que te pone música en la noche: relajado, cálido, ' +
  'con buen humor y natural. Ritmo PAUSADO, sin prisa, con pausas cortas en las comas y los puntos. Nada de locutor ' +
  'de radio ni de anuncio. Pronuncia los nombres de artistas y canciones como se dicen en México.';
// La voz de Cloudflare (Deepgram Aura 2 en español, Workers AI: binding `AI`). Opcional: AURA_VOZ.
const AURA_MODELO = '@cf/deepgram/aura-2-es';
const AURA_VOZ = 'nestor';
export const VOCES_AURA = ['nestor', 'sirio', 'alvaro', 'javier', 'aquila', 'carina', 'celeste', 'diana', 'estrella', 'selena'];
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

const fijos = (env) => (variable(env, 'GEMINI_MODELOS_VOZ') || '').split(',').map((m) => m.trim()).filter(Boolean);

/**
 * Los modelos de voz que Google tiene HOY: se le pregunta la lista (1 vez al día, guardada en KV) y se quedan los que
 * dicen "tts". Así, cuando Google quite unos (p. ej. los "preview") y saque otros, Rolo cambia solo, sin tocar nada.
 * Orden: primero los que no son de prueba, luego flash antes que pro, y los más nuevos primero.
 * GEMINI_MODELOS_VOZ (opcional) manda sobre esto.
 */
async function modelosVivos(env, kv) {
  const f = fijos(env);
  if (f.length) return f;
  const llave = variable(env, 'GEMINI_API_KEY');
  const guardados = kv ? await kv.get('voz:modelos:v1', 'json').catch(() => null) : null;
  if (Array.isArray(guardados) && guardados.length) return guardados;
  if (!llave) return MODELOS.split(',');
  try {
    const nombres = [];
    let pagina = '';
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200${pagina ? '&pageToken=' + encodeURIComponent(pagina) : ''}`,
        { headers: { 'x-goog-api-key': llave }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) break;
      const j = await r.json();
      for (const m of j.models || []) {
        const n = String(m.name || '').replace(/^models\//, '');
        if (/tts/i.test(n) && (m.supportedGenerationMethods || []).includes('generateContent')) nombres.push(n);
      }
      pagina = j.nextPageToken;
      if (!pagina) break;
    }
    const version = (n) => Number((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1]) || 0;
    const lista = [...new Set(nombres)].sort((a, b) =>
      (/preview|exp/.test(a) - /preview|exp/.test(b)) || (/pro/.test(a) - /pro/.test(b)) || (version(b) - version(a))).slice(0, 3);
    if (lista.length) {
      if (kv) await kv.put('voz:modelos:v1', JSON.stringify(lista), { expirationTtl: 86400 }).catch(() => {});
      return lista;
    }
  } catch (e) { /* sin lista: los de siempre */ }
  return MODELOS.split(',');
}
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

/**
 * Gemini a veces deja un chirrido al final (Moisés: "como interferencia"). Se corta lo que va después del último tramo
 * con voz de verdad (más 150 ms de aire) y se apaga suave en los últimos 60 ms. PCM de 16 bits.
 */
function limpiarFinal(pcm, rate) {
  const n = Math.floor(pcm.length / 2);
  if (n < rate / 2) return pcm.subarray(0, n * 2);
  const m = new Int16Array(pcm.buffer, pcm.byteOffset, n).slice();
  const ventana = Math.floor(rate * 0.02);
  // Volumen de la voz: el más alto de las ventanas; "voz" = ventana con más del 8 % de eso.
  let max = 0;
  const niveles = [];
  for (let i = 0; i + ventana <= n; i += ventana) {
    let suma = 0;
    for (let j = i; j < i + ventana; j++) suma += m[j] * m[j];
    const rms = Math.sqrt(suma / ventana);
    niveles.push(rms);
    if (rms > max) max = rms;
  }
  let ultimo = niveles.length - 1;
  while (ultimo > 0 && niveles[ultimo] < max * 0.08) ultimo--;
  const fin = Math.min(n, (ultimo + 1) * ventana + Math.floor(rate * 0.15));
  const fundido = Math.min(fin, Math.floor(rate * 0.06));
  for (let k = 0; k < fundido; k++) m[fin - 1 - k] = Math.round(m[fin - 1 - k] * (k / fundido));
  return new Uint8Array(m.buffer, 0, fin * 2);
}

async function decir(env, kv, texto, voz) {
  const llave = variable(env, 'GEMINI_API_KEY');
  if (!llave) return { error: 'Falta GEMINI_API_KEY', intentos: [] };
  const intentos = [];
  const inicio = Date.now();
  for (const modelo of await modelosVivos(env, kv)) {
    if (kv && (await kv.get(`rolo:agotado:${modelo}`))) { intentos.push(`${modelo}: sin cuota por ahora`); continue; }
    const t0 = Date.now();
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': llave },
        body: JSON.stringify({
          // Solo la frase: los modelos nuevos LEÍAN en voz alta las indicaciones de estilo (Moisés, 8 dic).
          contents: [{ parts: [{ text: texto }] }],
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
      const pcm = limpiarFinal(base64ABytes(parte.inlineData.data), rate);
      return { audio: wav(pcm, rate), por: modelo, ms: Date.now() - inicio, intentos };
    } catch (e) {
      intentos.push(`${modelo}: ${e?.name === 'TimeoutError' ? 'tardó más de 25 s' : (e?.message || e)} (${Date.now() - t0} ms)`);
    }
  }
  return { error: 'Gemini no dio la voz', intentos };
}

function ia(env) {
  if (!env) return null;
  if (env.AI && typeof env.AI.run === 'function') return env.AI;
  const k = Object.keys(env).find((x) => x.trim().toUpperCase() === 'AI');
  return k && typeof env[k]?.run === 'function' ? env[k] : null;
}

const vozAura = (env, pedida) => {
  const v = String(pedida || '').trim().toLowerCase();
  if (VOCES_AURA.includes(v)) return v;
  const e = (variable(env, 'AURA_VOZ') || '').toLowerCase();
  return VOCES_AURA.includes(e) ? e : AURA_VOZ;
};

/** Lo que devuelva Workers AI (stream, buffer, bytes o {audio: base64}) → bytes. */
async function aBytes(x) {
  if (!x) return null;
  if (x instanceof Uint8Array) return x;
  if (x instanceof ArrayBuffer) return new Uint8Array(x);
  if (typeof x.getReader === 'function') return new Uint8Array(await new Response(x).arrayBuffer());
  if (typeof x.arrayBuffer === 'function') return new Uint8Array(await x.arrayBuffer());
  if (typeof x.audio === 'string') return base64ABytes(x.audio);
  if (x.audio) return aBytes(x.audio);
  return null;
}

function tipoDe(b) {
  const t = String.fromCharCode(...b.slice(0, 4));
  if (t === 'RIFF') return 'audio/wav';
  if (t === 'OggS') return 'audio/ogg';
  if (t === 'fLaC') return 'audio/flac';
  return 'audio/mpeg';
}

async function decirAura(env, texto, voz) {
  const ai = ia(env);
  if (!ai) return { error: 'Cloudflare: falta el binding AI', intentos: ['aura: falta el binding AI'] };
  const intentos = [];
  const inicio = Date.now();
  // Primero con voz y WAV; si no acepta algo de eso, más simple (no se pudo leer su documentación desde aquí).
  const pruebas = [
    { text: texto, speaker: voz, encoding: 'linear16', container: 'wav' },
    { text: texto, speaker: voz },
    { text: texto },
  ];
  for (const entrada of pruebas) {
    try {
      const b = await aBytes(await ai.run(AURA_MODELO, entrada));
      if (b && b.length > 100) return { audio: b, tipo: tipoDe(b), por: `aura-2-es (${entrada.speaker || 'su voz'})`, ms: Date.now() - inicio, intentos };
      intentos.push(`aura ${Object.keys(entrada).join('+')}: sin audio`);
    } catch (e) {
      intentos.push(`aura ${Object.keys(entrada).join('+')}: ${String(e?.message || e).slice(0, 160)}`);
    }
  }
  return { error: 'Cloudflare no dio la voz', intentos };
}

const vozOpenAI = (env, pedida) => {
  if (pedida && VOCES_OPENAI.includes(pedida)) return pedida;
  const v = variable(env, 'OPENAI_VOZ');
  return v && VOCES_OPENAI.includes(v) ? v : OPENAI_VOZ;
};

async function decirOpenAI(env, texto, voz) {
  // APAGADO hasta que Moisés diga (no quiere gastar sus créditos aún): hace falta OPENAI_ACTIVO = 1 además de la llave.
  if (variable(env, 'OPENAI_ACTIVO') !== '1') return { error: 'OpenAI apagado', intentos: ['openai: apagado'] };
  const llave = variable(env, 'OPENAI_API_KEY');
  const modelo = variable(env, 'OPENAI_MODELO_VOZ') || OPENAI_MODELO;
  if (!llave) return { error: 'Sin OPENAI_API_KEY', intentos: ['openai: sin OPENAI_API_KEY'] };
  const t0 = Date.now();
  try {
    const r = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { authorization: `Bearer ${llave}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: modelo, voice: voz, input: texto, instructions: OPENAI_ESTILO, response_format: 'mp3' }),
    });
    if (!r.ok) {
      const t = (await r.text().catch(() => '')).slice(0, 200);
      return { error: `OpenAI ${r.status}`, intentos: [`${modelo}: respondió ${r.status}: ${t}`] };
    }
    const audio = new Uint8Array(await r.arrayBuffer());
    if (audio.length < 500) return { error: 'OpenAI sin audio', intentos: [`${modelo}: llegó vacía`] };
    return { audio, tipo: 'audio/mpeg', por: modelo, modelo, ms: Date.now() - t0, intentos: [] };
  } catch (e) {
    return { error: String(e), intentos: [`${modelo}: ${String(e?.message || e).slice(0, 200)}`] };
  }
}

function comoAudio(res, voz) {
  return new Response(res.audio, {
    headers: {
      'content-type': res.tipo || 'audio/wav',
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
  const intentos = [];
  // OpenAI primero (suena mejor y sin ruido al final); si no hay llave o falla, lo de antes.
  if (d?.openai !== false) {
    const vo = vozOpenAI(env, d?.vozOpenAI);
    const r0 = await decirOpenAI(env, texto, vo);
    if (r0.audio) return comoAudio(r0, vo);
    intentos.push(...r0.intentos);
  }
  if (d?.gemini !== false) {
    const res = await decir(env, kv, texto, voz);
    if (res.audio) return comoAudio(res, voz);
    intentos.push(...res.intentos);
  }
  const aura = vozAura(env, d?.vozAura);
  const res2 = await decirAura(env, texto, aura);
  if (res2.audio) return comoAudio(res2, aura);
  intentos.push(...res2.intentos);
  console.log('Rolo sin voz:', JSON.stringify(intentos));
  return json({ ok: false, error: 'No salió la voz', intentos }, 503);
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const kv = kvDe(env);
  const pedida = url.searchParams.get('muestra');
  const pedidaAura = url.searchParams.get('aura');
  const pedidaOpenAI = url.searchParams.get('openai');
  if (pedidaOpenAI) {
    if (!VOCES_OPENAI.includes(pedidaOpenAI)) return json({ ok: false, error: 'Esa voz no existe' }, 404);
    const clave = `voz:muestra:openai1:${pedidaOpenAI}`;
    const guardada = kv ? await kv.get(clave, 'arrayBuffer') : null;
    if (guardada) return new Response(guardada, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'public, max-age=86400' } });
    const res = await decirOpenAI(env, MUESTRA, pedidaOpenAI);
    if (!res.audio) return json({ ok: false, error: res.error, intentos: res.intentos }, 503);
    if (kv) await kv.put(clave, res.audio).catch(() => {});
    return comoAudio(res, pedidaOpenAI);
  }
  if (pedidaAura) {
    if (!VOCES_AURA.includes(pedidaAura)) return json({ ok: false, error: 'Esa voz no existe' }, 404);
    const clave = `voz:muestra:aura1:${pedidaAura}`;
    const guardada = kv ? await kv.get(clave, 'arrayBuffer') : null;
    if (guardada) return new Response(guardada, { headers: { 'content-type': tipoDe(new Uint8Array(guardada)), 'cache-control': 'public, max-age=86400' } });
    const res = await decirAura(env, MUESTRA, pedidaAura);
    if (!res.audio) return json({ ok: false, error: res.error, intentos: res.intentos }, 503);
    if (kv) await kv.put(clave, res.audio).catch(() => {});
    return comoAudio(res, pedidaAura);
  }
  if (pedida) {
    if (!VOCES.includes(pedida)) return json({ ok: false, error: 'Esa voz no existe' }, 404);
    // Cada muestra se pide a Gemini UNA vez y se guarda (escucharlas otra vez no gasta cuota).
    const clave = `voz:muestra:v2:${pedida}`;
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
    modelos: await modelosVivos(env, kv),
    voces: VOCES,
    openai: { activo: variable(env, 'OPENAI_ACTIVO') === '1', llave: !!variable(env, 'OPENAI_API_KEY'), modelo: variable(env, 'OPENAI_MODELO_VOZ') || OPENAI_MODELO, voz: vozOpenAI(env, null), voces: VOCES_OPENAI },
    aura: { binding: !!ia(env), modelo: AURA_MODELO, voz: vozAura(env, null), voces: VOCES_AURA },
    escuchar: url.origin + '/rolo/voces.html',
  });
}
