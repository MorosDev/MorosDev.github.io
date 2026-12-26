// El recortador de portadas de Foster: le llega la dirección de una portada (o la portada misma) y regresa a quien sale en ella, sin su fondo.
// El recorte lo hace Cloudflare Images (segment: foreground). Cada portada de internet se recorta UNA vez y se guarda para todos: de las que hay que recortar,
// el plan gratis permite 5,000 nuevas al mes y al pasarse contesta un error, no cobra.
// Se guardan en D1 y no en KV: el KV gratis deja escribir unas 1,000 veces al día en toda la cuenta, y de ahí salen las playlists compartidas.
import PAGINA from './pagina.html';

/** De dónde se aceptan portadas: solo de donde Foster las saca. Sin esto, cualquiera lo usaría para sus fotos y se acabaría lo gratis. */
const DE_DONDE = [/^lh\d\.googleusercontent\.com$/, /^yt\d\.(googleusercontent|ggpht)\.com$/, /^i\d?\.ytimg\.com$/, /^is\d-ssl\.mzstatic\.com$/];
const LADO = 800;
const MAX_BYTES = 3 * 1024 * 1024;
/** Tope propio, por debajo del de Cloudflare. */
const AL_MES = 4500;
const POR_MINUTO = 40;
/** Al cambiar cómo se recorta, se sube para no regresar los de antes. */
const VERSION = 'r1';
/** Cuántos se guardan: la base gratis llega a 500 MB. Al pasar de aquí se van los más viejos. */
const GUARDADOS = 10000;

const encabezados = { 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff' };
const falla = (estado, codigo, que) => new Response(JSON.stringify({ error: codigo, que }), { status: estado, headers: { ...encabezados, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

/** Quién ha pedido en el último minuto. Vive en la memoria de esta copia del Worker: es un freno suave, no guarda nada de nadie. */
const pedidos = new Map();
function vaRapido(quien, ahora = Date.now()) {
  const suyos = (pedidos.get(quien) || []).filter((t) => ahora - t < 60_000);
  suyos.push(ahora);
  if (pedidos.size > 2000) pedidos.clear();
  pedidos.set(quien, suyos);
  return suyos.length > POR_MINUTO;
}

async function huella(datos) {
  const h = await crypto.subtle.digest('SHA-256', typeof datos === 'string' ? new TextEncoder().encode(datos) : datos);
  return Array.from(new Uint8Array(h).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** La misma portada llega en muchos tamaños: siempre se pide y se guarda la de un solo tamaño. */
export function normal(direccion) {
  let u;
  try { u = new URL(direccion); } catch { return null; }
  if (u.protocol !== 'https:' || !DE_DONDE.some((d) => d.test(u.hostname))) return null;
  if (/googleusercontent|ggpht/.test(u.hostname)) return `https://${u.hostname}${u.pathname.replace(/=.*$/, '')}=w${LADO}-h${LADO}-l90-rj`;
  if (/mzstatic/.test(u.hostname)) return `https://${u.hostname}${u.pathname.replace(/\/\d+x\d+[a-z-]*\.(jpg|png|webp)$/, `/${LADO}x${LADO}bb.jpg`)}`;
  return `https://${u.hostname}${u.pathname}`;
}

const mes = () => new Date().toISOString().slice(0, 7);

const guardado = async (env, clave) => (await env.RECORTES.prepare('SELECT foto FROM recortes WHERE clave = ?').bind(clave).first('foto')) ?? null;

async function guardar(env, clave, bytes) {
  const r = await env.RECORTES.prepare('INSERT OR REPLACE INTO recortes (clave, foto) VALUES (?, ?)').bind(clave, bytes).run();
  const van = r.meta.last_row_id;
  if (van > GUARDADOS && van % 50 === 0) await env.RECORTES.prepare('DELETE FROM recortes WHERE rowid <= ?').bind(van - GUARDADOS).run();
}

/** Con [clave] se guarda el recorte para todos; sin ella no queda nada aquí. */
async function recortar(env, ctx, foto, clave) {
  // Se aparta antes de recortar: así, aunque lleguen muchas a la vez, no se pasa del tope.
  const van = await env.RECORTES.prepare('INSERT INTO cuenta (mes, van) VALUES (?, 1) ON CONFLICT (mes) DO UPDATE SET van = van + 1 RETURNING van').bind(mes()).first('van');
  if (van > AL_MES) return falla(429, 'tope', `Este mes ya se recortaron ${AL_MES}`);
  const empieza = Date.now();
  let bytes;
  try {
    const sale = await env.IMAGES.input(new Blob([foto]).stream())
      .transform({ width: LADO, height: LADO, fit: 'cover' })
      .transform({ segment: 'foreground' })
      // De aquí solo interesa la silueta (la app le pone los colores de la portada que ya tiene), así que los colores van con lo mínimo.
      .output({ format: 'image/webp', quality: 40 });
    bytes = await sale.response().arrayBuffer();
  } catch (e) {
    return falla(502, `images ${e.code ?? ''}`.trim(), String(e.message || e).slice(0, 300));
  }
  // Si no se pudo guardar, el recorte sirve igual: la próxima vez se hace otra vez.
  if (clave) ctx.waitUntil(guardar(env, clave, bytes).catch((e) => console.error('no se guardó', e)));
  return imagen(bytes, { 'x-recorte': 'nuevo', 'x-tardo': String(Date.now() - empieza), ...(clave ? {} : { 'cache-control': 'no-store' }) });
}

const imagen = (bytes, mas) => new Response(bytes, { headers: { ...encabezados, 'content-type': 'image/webp', 'cache-control': 'public, max-age=2592000', 'access-control-expose-headers': 'x-recorte, x-tardo', ...mas } });

async function pedido(request, env, ctx, url) {
  if (vaRapido(request.headers.get('cf-connecting-ip') || '')) return falla(429, 'despacio', 'Demasiados en un minuto');
  if (request.method === 'POST') {
    if (Number(request.headers.get('content-length')) > MAX_BYTES) return falla(413, 'grande', 'La foto pesa demasiado');
    const foto = await request.arrayBuffer();
    if (!foto.byteLength || foto.byteLength > MAX_BYTES) return falla(413, 'grande', 'La foto pesa demasiado o viene vacía');
    // La que trae un archivo puede ser cualquier foto: se recorta y se olvida. La app guarda su recorte.
    return recortar(env, ctx, foto, null);
  }
  const direccion = normal(url.searchParams.get('u') || '');
  if (!direccion) return falla(400, 'direccion', 'Esa dirección no es de una portada');
  const clave = `${VERSION}:u:${await huella(direccion)}`;
  const ya = await guardado(env, clave);
  if (ya) return imagen(new Uint8Array(ya), { 'x-recorte': 'guardado' });
  const r = await fetch(direccion);
  if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image/')) return falla(502, 'portada', `La portada contestó ${r.status}`);
  const foto = await r.arrayBuffer();
  if (foto.byteLength > MAX_BYTES) return falla(413, 'grande', 'La portada pesa demasiado');
  return recortar(env, ctx, foto, clave);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: { ...encabezados, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type' } });
    if (url.pathname === '/recorte') {
      try { return await pedido(request, env, ctx, url); } catch (e) { return falla(500, 'interno', String((e && e.message) || e).slice(0, 300)); }
    }
    if (url.pathname === '/estado') {
      const van = env.RECORTES ? (await env.RECORTES.prepare('SELECT van FROM cuenta WHERE mes = ?').bind(mes()).first('van')) ?? 0 : null;
      return new Response(JSON.stringify({ images: !!env.IMAGES, guarda: !!env.RECORTES, van, tope: AL_MES }), { headers: { ...encabezados, 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/') return new Response(PAGINA, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    return falla(404, 'nada', 'Aquí no hay nada');
  },
};
