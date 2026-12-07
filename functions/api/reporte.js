import { kvDe } from '../../lib/playlists.js';

// POST https://onixmusic.pages.dev/api/reporte  →  { numero, nuevo }
//
// Reportes de fallos de Ónix. La app NO trae ninguna llave (la APK es pública): manda el reporte aquí y esta función,
// con la llave guardada en Cloudflare (variable secreta GITHUB_REPORTES: token de GitHub que solo puede escribir
// Issues en MorosDev/On-x), crea el Issue. Mismo fallo (misma "firma") mientras su Issue siga abierto = comentario en
// ese Issue, no uno nuevo. Límite por celular/red al día; la IP no se guarda (solo un resumen revuelto, 2 días).

const REPO = 'MorosDev/On-x';
const MAX_BYTES = 32 * 1024;
const POR_DIA = 6;
const CAUSAS = ['BLOQUEO', 'SIN_RED', 'NO_DISPONIBLE', 'SIN_FUENTE', 'MUESTRA', 'ARCHIVO', 'DESCARGA', 'CIERRE', 'OTRO'];

function json(cuerpo, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'content-type': 'application/json; charset=utf-8' } });
}

const texto = (t, max) => String(t ?? '').slice(0, max);

/** La llave de GitHub, aunque su nombre en Cloudflare haya quedado con espacios o minúsculas. */
function llaveDe(env) {
  if (!env) return null;
  if (env.GITHUB_REPORTES) return String(env.GITHUB_REPORTES).trim();
  const clave = Object.keys(env).find((k) => k.trim().toUpperCase() === 'GITHUB_REPORTES');
  return clave ? String(env[clave]).trim() : null;
}

async function resumen(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Lo que escribe la gente va tal cual, pero sin avisar a nadie de GitHub (@nombre) ni romper los bloques. */
const seguro = (t) => String(t ?? '').replace(/@/g, '@​').replace(/```/g, 'ʼʼʼ');

function github(token, ruta, metodo = 'GET', cuerpo) {
  return fetch(`https://api.github.com/repos/${REPO}${ruta}`, {
    method: metodo,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'onix-reportes',
      ...(cuerpo ? { 'content-type': 'application/json' } : {}),
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
}

function cuerpoDe(d, causa) {
  const filas = [
    ['Versión', d.version],
    ['Android', d.android],
    ['Celular', d.celular],
    ['Cuándo', d.cuando],
    ['Cómo llegó', d.automatico ? 'solo (cierre, con permiso)' : 'lo mandó la persona'],
  ].filter(([, v]) => v);
  const partes = [];
  partes.push(`**${seguro(texto(d.titulo, 200))}**` + (d.cancion ? ` · ${seguro(texto(d.cancion, 200))}` : ''));
  if (d.mensaje) partes.push(seguro(texto(d.mensaje, 4000)).split('\n').map((l) => '> ' + l).join('\n'));
  partes.push('| | |\n|---|---|\n' + filas.map(([k, v]) => `| ${k} | ${seguro(texto(v, 120)).replace(/\|/g, '/')} |`).join('\n'));
  if (d.tecnico) partes.push('<details><summary>Detalles técnicos</summary>\n\n```\n' + seguro(texto(d.tecnico, 12000)) + '\n```\n</details>');
  partes.push(`<sub>Causa: ${causa}</sub>`);
  return partes.join('\n\n');
}

export async function onRequestPost({ request, env }) {
  const token = llaveDe(env);
  if (!token) return json({ error: 'Falta la llave de GitHub en Cloudflare (GITHUB_REPORTES)' }, 503);
  const crudo = await request.text();
  if (crudo.length > MAX_BYTES) return json({ error: 'El reporte es demasiado grande' }, 413);
  let d;
  try { d = JSON.parse(crudo); } catch (e) { d = null; }
  if (!d || typeof d !== 'object' || !texto(d.titulo, 200).trim()) return json({ error: 'Reporte vacío o mal formado' }, 400);
  const causa = CAUSAS.includes(d.causa) ? d.causa : 'OTRO';

  // Límite al día por red. La IP solo entra revuelta y se olvida en 2 días.
  const kv = kvDe(env);
  if (kv) {
    const ip = request.headers.get('cf-connecting-ip') || '';
    const clave = `rep:${(await resumen('onix-reportes|' + ip)).slice(0, 20)}:${new Date().toISOString().slice(0, 10)}`;
    const van = Number(await kv.get(clave)) || 0;
    if (van >= POR_DIA) return json({ error: 'Ya llegaron varios reportes tuyos hoy. Gracias: con esos alcanza.' }, 429);
    await kv.put(clave, String(van + 1), { expirationTtl: 2 * 86400 });
  }

  const cuerpo = cuerpoDe(d, causa);
  // El mismo fallo: comentario en su Issue mientras siga abierto.
  const firma = texto(d.firma, 300).trim();
  const claveFirma = kv && firma ? `repf:${(await resumen(firma)).slice(0, 32)}` : null;
  if (claveFirma) {
    const previo = Number(await kv.get(claveFirma)) || 0;
    if (previo) {
      const r = await github(token, `/issues/${previo}`);
      if (r.ok && (await r.json()).state === 'open') {
        const c = await github(token, `/issues/${previo}/comments`, 'POST', { body: cuerpo });
        if (c.ok) return json({ numero: previo, nuevo: false });
      }
    }
  }

  const etiquetas = ['reporte', causa.toLowerCase().replace(/_/g, '-')];
  if (d.automatico) etiquetas.push('automatico');
  const titulo = `[${causa}] ${texto(d.titulo, 100)}` + (d.version ? ` · ${texto(d.version, 20)}` : '');
  const r = await github(token, '/issues', 'POST', { title: titulo, body: cuerpo, labels: etiquetas });
  if (!r.ok) {
    const detalle = await r.text();
    console.log('GitHub no creó el Issue', r.status, detalle.slice(0, 300));
    return json({ error: `GitHub respondió ${r.status}` }, 502);
  }
  const numero = (await r.json()).number;
  if (claveFirma) await kv.put(claveFirma, String(numero), { expirationTtl: 90 * 86400 });
  return json({ numero, nuevo: true });
}
