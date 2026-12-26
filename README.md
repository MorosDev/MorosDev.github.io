# Links de Ónix

Página de los links que comparte Ónix. Se publica en **https://onixmusic.pages.dev** (Cloudflare Pages, se despliega
solo al subir a `main`) y también en `morosdev.github.io` (GitHub Pages: ahí siguen funcionando los links viejos
`/c/?v=…&t=…&a=…`).

- `/c/<id de YouTube>`: canción. `functions/c/[id].js` pide título y artista a YouTube (oEmbed) y arma la página con
  su tarjeta (og:*) para WhatsApp.
- `/o/<código>`: canción OCULTA. El código es el id revuelto (`desocultar` en `lib/onix.js`, igual que en la app).
  La página y la tarjeta (`oculta.jpg`) no dicen cuál es.
- `/p/<código>`: PLAYLIST compartida. La app la sube con `POST /api/playlist` (se guarda en Cloudflare KV, variable
  `PLAYLISTS` = espacio `onix-playlists`) y la lee con `GET /api/p/<código>`. `lib/playlists.js`. Oculta = página misteriosa.
- `/api/reporte`: REPORTES de fallos de la app (`functions/api/reporte.js`). La app manda el reporte y aquí se crea un
  Issue en `MorosDev/On-x` con la llave guardada en Cloudflare (secreto `GITHUB_REPORTES`: token fine-grained solo de
  On-x con Issues de lectura y escritura). El mismo fallo se junta como comentario en su Issue abierto; máx. 6 al día
  por red (la IP se guarda revuelta 2 días en el KV). Sin la llave contesta 503.
- `/api/rolo`: la IA de ROLO, el DJ de Ónix (`functions/api/rolo.js`; instrucciones y revisiones en `lib/rolo.js`,
  se cambian aquí sin sacar versión de la app). La app manda candidatas reales y la IA solo elige, ordena y escribe la
  frase. Gemini (secreto `GEMINI_API_KEY`; modelos en `GEMINI_MODELOS_ENTENDER/_PEDIDO/_AUTO`, opcional) → Workers AI
  (binding `AI`, modelo en `CF_MODELO`, opcional) → 503 y la app lo arma sola. `GET /api/rolo` dice qué falta;
  `GET /api/rolo?probar=1` hace una prueba real. Nunca le habla a YouTube; máx. 120 al día por red.
- `/api/voz`: la VOZ de Rolo (`functions/api/voz.js`): `POST {texto, voz?}` → WAV con Gemini (texto a voz; misma
  `GEMINI_API_KEY`; voz por defecto en `GEMINI_VOZ`, modelos en `GEMINI_MODELOS_VOZ`, opcionales). Máx. 150 al día por
  red. Las 30 voces se oyen en `/rolo/voces.html` (cada muestra se genera una vez y se guarda en el KV).
  Respaldo y voz de lo no importante (`gemini: false`): Deepgram Aura 2 en español por Workers AI (binding `AI`;
  voz en `AURA_VOZ`, opcional). Si ninguna sale, la app usa la voz del celular.
- `recorte/`: el RECORTADOR de portadas de Foster. Es un Worker aparte (Pages no acepta el binding de Images); cómo ponerlo, en su
  `LEEME.md`.
- `lib/onix.js`: lo compartido (páginas, oEmbed, código de las ocultas).
- `404.html`: en GitHub Pages manda `/c/<id>` y `/o/<código>` a onixmusic.pages.dev.

- `.well-known/assetlinks.json`: le dice a Android que estos links son de la app `dev.moros.onix`
  (huella SHA-256 del certificado con que se firma la APK; es pública, no es la llave).
- `c/index.html`: lo que ve quien NO tiene Ónix (qué canción es). Con Ónix instalado ni se ve.
- `.nojekyll`: para que GitHub Pages publique la carpeta `.well-known`.

Si algún día cambia la llave de firma, hay que cambiar la huella aquí.
