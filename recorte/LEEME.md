# El recortador de portadas

Un Worker de Cloudflare aparte de la página: Pages no acepta el binding de Images, que es el que recorta. Se despliega solo con lo que hay en esta carpeta.

## Ponerlo la primera vez
1. En dash.cloudflare.com: **Workers y Pages → Crear → Importar un repositorio** y escoger `MorosDev.github.io`.
2. Nombre: `foster-recorte`. En la configuración avanzada, **directorio raíz**: `recorte`. Lo demás se queda como viene.
3. Desplegar. El espacio donde se guardan los recortes se crea solo.
4. Abrir la dirección que da (`https://foster-recorte.<algo>.workers.dev`) y tocar «Recortar todas».

No hay que contratar nada: todas las cuentas traen 5,000 imágenes nuevas al mes en Images y al pasarse da un error, no cobra. El Worker se detiene antes, en 4,500.

## Qué contesta
- `GET /recorte?u=<portada>`: WebP de 800 × 800 con el fondo transparente. Solo acepta portadas de donde Foster las saca.
- `POST /recorte` con la foto en el cuerpo: lo mismo, para la portada que trae un archivo.
- `GET /estado`: si tiene todo conectado y cuántos recortes van este mes.
- `/`: la página de prueba.

Cada portada se recorta una vez y se guarda para todos, por la huella de su dirección o de sus bytes. No se guarda quién la pidió.
