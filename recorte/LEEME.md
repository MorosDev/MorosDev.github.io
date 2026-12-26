# El recortador de portadas

Un Worker de Cloudflare aparte de la página: Pages no acepta el binding de Images, que es el que recorta. Ya está puesto: `https://foster-recorte.morosskotadi666.workers.dev` (esa misma dirección es la página de prueba).

## Cambiarlo
Subir cambios a esta carpeta **no** lo actualiza: hay que desplegarlo, con `wrangler deploy` desde aquí o con el conector de Cloudflare de Claude. Si algún día se pone en otra cuenta: crear la base `foster_recortes`, correrle `esquema.sql`, poner su ID en
`wrangler.toml` y desplegar.

No hay que contratar nada: todas las cuentas traen 5,000 imágenes nuevas al mes en Images y al pasarse da un error, no cobra. El Worker se detiene antes, en 4,500. Los recortes se guardan en D1 (100,000 escrituras gratis al día) y no en KV, que gratis deja unas 1,000
al día en toda la cuenta y de ahí salen las playlists compartidas.

## Qué contesta
- `GET /recorte?u=<portada>`: WebP de 800 × 800 con el fondo transparente. Solo acepta portadas de donde Foster las saca.
- `POST /recorte` con la foto en el cuerpo: lo mismo, para la portada que trae un archivo. Esa no se guarda, ni ella ni su recorte.
- `GET /estado`: si tiene todo conectado y cuántos recortes van este mes.
- `/`: la página de prueba.

Cada portada de internet se recorta una vez y se guarda para todos, por la huella de su dirección. No se guarda quién la pidió.
