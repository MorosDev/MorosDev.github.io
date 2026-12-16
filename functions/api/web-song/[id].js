import { datosDe } from '../../../lib/onix.js';
export async function onRequestGet({ params }) {
  const id = params.id;
  if (!/^[A-Za-z0-9_-]{11}$/.test(id || '') || id.startsWith('sc_')) {
    return new Response(JSON.stringify({error:'ID inválido'}), {status:400,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
  }
  const datos = await datosDe(id);
  return new Response(JSON.stringify({title:datos?.titulo || '',artist:datos?.artista || ''}), {headers:{'content-type':'application/json; charset=utf-8','cache-control':datos?'public, max-age=3600':'no-store'}});
}
