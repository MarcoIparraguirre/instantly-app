# Landing: recorrido / workflow

Regenerar los cuatro archivos desde la raíz del repositorio:

```powershell
python scripts/render-landing-inbox.py --language both
```

Requiere Python, Pillow con soporte FreeType/WOFF2, FFmpeg en PATH y las
fuentes de `node_modules` (`npm install`). No requiere red ni sesiones de usuario.
`--language es` o `--language en` permite regenerar un idioma.
`--review-dir <directorio>` exporta una imagen de cada escena para revisión.

Salidas: `public/landing/inbox-{es,en}.{mp4,webp}`. El generador no modifica
otros recursos de la landing. Conserva los datos ficticios de Estudio Sur.

- Resolución: 1160 × 682; 25 fps; duración: 50 segundos.
- MP4: H.264, yuv420p, CRF 20, faststart; sin audio.
- Póster WebP: escena de importación con columnas y origen de la lista.
- Texto español íntegramente en tuteo; el contenido de ambos idiomas está en
  `COPY` y se valida antes de renderizar.
- Fuentes locales Outfit, Plus Jakarta Sans (solo wordmark) y JetBrains Mono.
- Isotipo oficial `public/brand/sendipides-mark.png` sobre superficie blanca.
- Subtítulos y progreso en la franja superior (y=64–169), fuera del área de
  controles nativos incluso al reducir el tamaño del reproductor.
- Últimos 82 píxeles libres de texto y acciones. No se desactivan los controles.

| Tiempo | Escena |
| --- | --- |
| 0–7 s | Casillas propias: SMTP, Google Workspace, Microsoft 365 |
| 7–15 s | Importar CSV, vincular columnas y registrar origen |
| 15–23 s | Primer correo personalizado y vista previa |
| 23–30 s | Seguimiento, horario y límites diarios por casilla |
| 30–37 s | Leer una respuesta en Unibox |
| 37–44 s | Redactar la respuesta desde la casilla original |
| 44–50 s | Respuesta enviada e historial compartido |

Para validar un MP4 generado:

```powershell
ffprobe -v error -show_entries stream=codec_name,width,height,pix_fmt,r_frame_rate:format=duration -of json public/landing/inbox-es.mp4
ffmpeg -v error -i public/landing/inbox-es.mp4 -f null -
```
