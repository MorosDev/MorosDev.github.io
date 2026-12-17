// Página de escucha web; el reproductor oficial conserva sus controles y marca.
export const estilosEscucha = `
:root{color-scheme:dark;--ink:#f1eee7;--muted:#a29f99;--line:rgba(255,255,255,.13);--paper:#e9e3d6;--bg:#121211}
*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100dvh;background:var(--bg);color:var(--ink);font:400 15px/1.5 Manrope,system-ui,sans-serif;overflow-x:hidden}
a{color:inherit}button{font:inherit;cursor:pointer}button:focus-visible,a:focus-visible{outline:2px solid #e8dcb9;outline-offset:5px}
.atmosfera{position:fixed;inset:0;pointer-events:none;z-index:-1;overflow:hidden;background:radial-gradient(ellipse at top,#302c29,transparent 70%)}
.atmosfera img{width:100%;height:100%;object-fit:cover;filter:blur(75px) saturate(.65);opacity:.25;transform:scale(1.3)}
.shell{width:min(1120px,100%);margin:auto;padding:0 clamp(20px,5vw,64px);position:relative;isolation:isolate}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:26px 0;border-bottom:1px solid var(--line)}
.wordmark{text-decoration:none;font:600 28px/1 Georgia,serif;letter-spacing:-.07em}
.wordmark span{font:400 10px/1 Manrope,sans-serif;letter-spacing:.14em;margin-left:9px;color:var(--muted)}
nav{display:flex;gap:15px;align-items:center}.navlink{color:var(--muted);font-size:12px;text-decoration:none}.app{font-size:12px;text-decoration:none;color:var(--muted);border:1px solid var(--line);padding:9px 13px;border-radius:100px}
.layout{display:grid;grid-template-columns:minmax(0,.96fr) minmax(0,1fr);gap:clamp(30px,7vw,90px);align-items:center;padding:clamp(36px,7vw,92px) 0}
.art{min-width:0;margin:0}.artwork{aspect-ratio:1;background:#252321;overflow:hidden;border:1px solid var(--line);border-radius:4px;box-shadow:0 28px 75px #0006}
.artwork img{width:100%;height:100%;object-fit:cover;display:block}.artwork.empty{display:grid;place-items:center;font:96px Georgia,serif;color:#7c776e}
figcaption{display:flex;justify-content:space-between;gap:10px;margin-top:14px;color:var(--muted);font-size:10px;letter-spacing:.13em;text-transform:uppercase}
.info{min-width:0}.eyebrow{font-size:10px;text-transform:uppercase;letter-spacing:.18em;color:var(--muted);margin:0 0 18px}
h1{font:400 clamp(34px,5vw,68px)/1.05 Georgia,serif;letter-spacing:-.045em;margin:0;overflow-wrap:anywhere}
.artist{color:var(--muted);font-size:16px;margin:12px 0 26px;overflow-wrap:anywhere}.player{margin:28px 0 18px;min-width:0}
.launch{display:flex;align-items:center;gap:16px;width:100%;text-align:left;color:#171612;background:var(--paper);border:0;padding:16px 20px;border-radius:5px;transition:background .2s}
.launch:hover{background:#fff8e9}.launch svg{flex:none;width:22px;height:22px;fill:currentColor}.launch strong{display:block;font-size:15px}.launch small{display:block;font-size:11px;opacity:.65}
.frame{width:100%;aspect-ratio:16/9;min-height:200px;border:0;display:block;background:#000;border-radius:4px}
.actions{display:flex;align-items:center;flex-wrap:wrap;gap:12px 20px;margin-top:20px}
.actions a,.actions button{font-size:12px;color:var(--ink);background:none;border:0;padding:5px 0;text-decoration:none}.actions a:hover,.actions button:hover{text-decoration:underline}
[hidden]{display:none!important}.note{font-size:12px;color:var(--muted);margin:10px 0;line-height:1.6}
.foot{border-top:1px solid var(--line);padding:20px 0 32px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;color:var(--muted);font-size:11px}.foot a{text-underline-offset:3px}
#status{min-height:1.5em}
@media(max-width:720px){.layout{grid-template-columns:1fr;gap:28px;padding:28px 0 36px}.art{width:min(100%,360px);margin:auto}.top{padding:18px 0}.wordmark{font-size:25px}h1{font-size:clamp(32px,9vw,48px)}.artist{margin-bottom:18px}.player{margin-top:20px}.atmosfera img{filter:blur(50px)}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`;
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const download = 'https://github.com/MorosDev/onix-releases/releases/latest';
export const esYoutube = id => /^[A-Za-z0-9_-]{11}$/.test(id || '') && !id.startsWith('sc_');

export function cuerpoEscucha(id, titulo, artista, portada) {
  const yt = esYoutube(id);
  const video = yt ? 'https://www.youtube.com/watch?v=' + id : '';
  const image = portada ? '<img src="' + escape(portada) + '" alt="" referrerpolicy="strict-origin-when-cross-origin">' : '';
  return `
<div class="shell"><div class="atmosfera" aria-hidden="true">${image}</div>
<header class="top"><a class="wordmark" href="/">ónix<span>WEB</span></a><nav aria-label="Navegación"><a class="navlink" href="/">Escuchar</a><a class="app" href="/app/">App Android</a></nav></header>
<main class="layout">
<figure class="art"><div class="artwork${image ? '' : ' empty'}">${image || '♫'}</div><figcaption><span>Ónix / Sesiones</span><span>Canción</span></figcaption></figure>
<section class="info">
<p class="eyebrow">Una canción compartida</p>
<h1>${escape(titulo)}</h1>
<p class="artist">${escape(artista || 'Ónix')}</p>
${yt ? `<div class="player" id="player" data-id="${escape(id)}"><button id="play" class="launch" type="button" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5 21 12 6 20.5Z"/></svg><span><strong>Escuchar ahora</strong><small>Reproductor de YouTube</small></span></button></div><p class="note">Escucha sin instalar Ónix. Si el reproductor no está disponible, abre la canción en YouTube.</p>` : '<p class="note">Esta fuente todavía no se reproduce en la web. Puedes abrirla en Ónix para Android.</p>'}
<div class="actions">
${yt ? '<a href="' + video + '" target="_blank" rel="noopener noreferrer">Abrir en YouTube ↗</a>' : ''}
<button id="share" type="button" hidden>Compartir</button>
<a id="abrir" href="/app/">Conoce Ónix para Android ↗</a>
</div><p class="note" role="status" id="status"></p>
</section></main>
<footer class="foot"><span>Ónix — música para compartir.</span><a href="/">Inicio de Ónix Web</a></footer>
</div>
<script>
(function(){
  var app=document.getElementById('abrir'), status=document.getElementById('status');
  if (/Android/i.test(navigator.userAgent)) {
    app.textContent='Abrir en Ónix ↗';
    app.href='intent://'+location.host+location.pathname+location.search+'#Intent;scheme=https;package=dev.moros.onix;S.browser_fallback_url='+encodeURIComponent(location.origin+'/app/')+';end';
  }
  var play=document.getElementById('play'), player=document.getElementById('player');
  if(play){play.hidden=false;play.addEventListener('click',function(){
    var frame=document.createElement('iframe');
    frame.className='frame';frame.title='Reproductor de YouTube';
    frame.src='https://www.youtube.com/embed/'+encodeURIComponent(player.dataset.id)+'?autoplay=1&playsinline=1&rel=0';
    frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin';
    player.replaceChildren(frame);frame.focus();
  },{once:true});}
  var share=document.getElementById('share');share.hidden=false;
  share.addEventListener('click',async function(){
    try {
      if(navigator.share){await navigator.share({title:document.title,url:location.href});return;}
      if(navigator.clipboard){await navigator.clipboard.writeText(location.href);status.textContent='Enlace copiado.';return;}
    } catch(e){if(e.name==='AbortError')return;}
    status.textContent='Copia el enlace desde la barra de direcciones.';
  });
})();
</script>`;
}
