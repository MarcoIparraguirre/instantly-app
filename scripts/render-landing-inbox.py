"""Render the bilingual landing walkthrough and posters from reviewed copy.

Requires Python + Pillow (FreeType with WOFF2 support), ffmpeg and npm install.
Run: python scripts/render-landing-inbox.py --language both
No browser session, customer data, network access or AI-generated UI is used.
"""

import argparse
from functools import lru_cache
import json
from pathlib import Path
import re
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SIZE = (1160, 682)
FPS = 25
DURATIONS = (7, 8, 8, 7, 7, 7, 6)
# Captions/progress are above the UI, so native controls cannot obscure them
# even when the video is scaled down. The bottom 82 pixels contain no content.
CONTENT_BOTTOM = 600
INK, GREEN, ACCENT = '#14213D', '#143326', '#0D9E59'
CANVAS, WHITE, SUBTLE = '#F5F8F6', '#FFFFFF', '#ECF2EF'
BORDER, MUTED, TINT = '#D6E2DC', '#475D54', '#E6F6EE'

COPY = {
    'es': {
        'sample': 'Datos de ejemplo',
        'areas': ['Casillas', 'Importar contactos', 'Secuencias', 'Secuencias', 'Unibox', 'Unibox', 'Unibox'],
        'steps': ['01 · Conecta e importa', '01 · Conecta e importa', '02 · Prepara la secuencia', '02 · Prepara la secuencia', '03 · Lee y responde', '03 · Lee y responde', '03 · Lee y responde'],
        'captions': [
            'Conecta tus casillas propias por SMTP, Google o Microsoft.',
            'Elige la secuencia, vincula las columnas y registra el origen de tu lista.',
            'Escribe el primer correo y personalízalo con los datos de tus contactos.',
            'Programa los seguimientos y define los límites diarios de cada casilla.',
            'Lee las respuestas de tus casillas en la bandeja compartida de Unibox.',
            'Responde desde Unibox con la casilla que inició la conversación.',
            'Tu respuesta queda en el mismo hilo, disponible para el equipo.',
        ],
        'titles': ['Conecta tus casillas', 'Importa tu lista', 'Prepara el primer correo', 'Define los seguimientos y el ritmo', 'Bandeja compartida · Unibox', 'Responde a Lucía', 'La conversación continúa'],
        'providers': ['Servidor SMTP', 'Google Workspace', 'Microsoft 365'],
        'connection': 'Tu cuenta de correo', 'connected': 'Conectada', 'connect': 'Conectar casilla',
        'own': 'Usa tus propias cuentas de correo para enviar y recibir respuestas.',
        'sequence': 'Secuencia de destino', 'campaign': 'Distribuidores del sur',
        'source': 'Origen de la lista', 'source_value': 'Formulario web · Solicitud de catálogo',
        'file': 'Archivo: distribuidores.csv', 'mapping': 'Columnas vinculadas: correo = Email · nombre = Nombre · empresa = Empresa',
        'columns': ['Correo', 'Nombre', 'Empresa'], 'import': 'Importar 3 contactos', 'imported': '3 contactos importados',
        'subject': 'Asunto', 'subject_value': 'Catálogo para {{empresa}}', 'message': 'Mensaje',
        'email': 'Hola {{nombre}},\n¿quieres conocer nuestro catálogo para {{empresa}}?\nPuedo enviarte las opciones que mejor encajen con tu equipo.',
        'preview': 'Vista previa · Lucía Acosta', 'preview_subject': 'Catálogo para Austral',
        'preview_message': 'Hola Lucía,\n¿quieres conocer nuestro catálogo para Austral?\nPuedo enviarte las opciones que mejor encajen con tu equipo.',
        'save': 'Guardar primer correo', 'saved': 'Primer correo guardado',
        'followup': 'Seguimiento 1', 'wait': 'Esperar 3 días',
        'followup_message': 'Hola {{nombre}}, ¿pudiste revisar mi correo anterior?',
        'schedule': 'Lunes a viernes · 09:00–17:00', 'limits': 'Límites diarios por casilla',
        'per_day': '30 correos / día', 'limit_note': 'Valores de ejemplo configurados por tu equipo.',
        'save_sequence': 'Guardar secuencia', 'sequence_saved': 'Secuencia guardada',
        'conversations': 'Conversaciones', 'reply_subject': 'Re: Catálogo para Austral',
        'received': 'Recibido · 10:42', 'incoming': 'Sí, envíame el catálogo. ¿Podemos hablar el jueves?',
        'from': 'Responder desde', 'reply': 'Responder', 'send': 'Enviar respuesta',
        'outgoing': '¡Claro, Lucía! Te envío el catálogo.\n¿Te sirve el jueves a las 10?',
        'sent': 'Respuesta enviada · 10:45', 'shared': 'Historial compartido con tu equipo',
    },
    'en': {
        'sample': 'Sample data',
        'areas': ['Mailboxes', 'Import contacts', 'Sequences', 'Sequences', 'Unibox', 'Unibox', 'Unibox'],
        'steps': ['01 · Connect and import', '01 · Connect and import', '02 · Prepare the sequence', '02 · Prepare the sequence', '03 · Read and reply', '03 · Read and reply', '03 · Read and reply'],
        'captions': [
            'Connect your own mailboxes through SMTP, Google or Microsoft.',
            'Choose the sequence, map the columns and record your list source.',
            'Write the first email and personalise it with your contacts’ details.',
            'Schedule follow-ups and set daily limits for each mailbox.',
            'Read replies from your mailboxes in the shared Unibox inbox.',
            'Reply in Unibox using the mailbox that started the conversation.',
            'Your reply stays in the same thread, available to your team.',
        ],
        'titles': ['Connect your mailboxes', 'Import your list', 'Prepare the first email', 'Set follow-ups and sending pace', 'Shared inbox · Unibox', 'Reply to Lucía', 'Keep the conversation going'],
        'providers': ['SMTP server', 'Google Workspace', 'Microsoft 365'],
        'connection': 'Your email account', 'connected': 'Connected', 'connect': 'Connect mailbox',
        'own': 'Use your own email accounts to send messages and receive replies.',
        'sequence': 'Destination sequence', 'campaign': 'Southern distributors',
        'source': 'List source', 'source_value': 'Website form · Catalogue request',
        'file': 'File: distributors.csv', 'mapping': 'Mapped columns: email = Email · name = Name · company = Company',
        'columns': ['Email', 'Name', 'Company'], 'import': 'Import 3 contacts', 'imported': '3 contacts imported',
        'subject': 'Subject', 'subject_value': 'Catalogue for {{company}}', 'message': 'Message',
        'email': 'Hi {{name}},\nWould you like to see our catalogue for {{company}}?\nI can send the options that best fit your team.',
        'preview': 'Preview · Lucía Acosta', 'preview_subject': 'Catalogue for Austral',
        'preview_message': 'Hi Lucía,\nWould you like to see our catalogue for Austral?\nI can send the options that best fit your team.',
        'save': 'Save first email', 'saved': 'First email saved',
        'followup': 'Follow-up 1', 'wait': 'Wait 3 days',
        'followup_message': 'Hi {{name}}, did you have a chance to read my previous email?',
        'schedule': 'Monday to Friday · 09:00–17:00', 'limits': 'Daily limits per mailbox',
        'per_day': '30 emails / day', 'limit_note': 'Example values configured by your team.',
        'save_sequence': 'Save sequence', 'sequence_saved': 'Sequence saved',
        'conversations': 'Conversations', 'reply_subject': 'Re: Catalogue for Austral',
        'received': 'Received · 10:42', 'incoming': 'Yes, please send the catalogue. Can we talk on Thursday?',
        'from': 'Reply from', 'reply': 'Reply', 'send': 'Send reply',
        'outgoing': 'Of course, Lucía! I’ll send you the catalogue.\nDoes Thursday at 10 work for you?',
        'sent': 'Reply sent · 10:45', 'shared': 'Conversation history shared with your team',
    },
}


@lru_cache(maxsize=64)
def font(size=20, weight=400, family='outfit'):
    path = ROOT / f'node_modules/@fontsource-variable/{family}/files/{family}-latin-wght-normal.woff2'
    result = ImageFont.truetype(str(path), size)
    result.set_variation_by_axes([weight])
    return result


def text(draw, xy, value, size=20, weight=400, color=INK, family='outfit', width=None):
    face = font(size, weight, family)
    if width is not None and draw.textlength(value, font=face) > width:
        raise ValueError(f'Text exceeds {width}px: {value}')
    draw.text(xy, value, font=face, fill=color, anchor='lt')


def paragraph(draw, xy, value, width, size=21, color=INK, weight=400):
    x, y = xy
    for line in value.split('\n'):
        current = ''
        for word in line.split(' '):
            candidate = (current + ' ' + word).strip()
            if draw.textlength(candidate, font=font(size, weight)) > width and current:
                text(draw, (x, y), current, size, weight, color)
                y += int(size * 1.4)
                current = word
            else:
                current = candidate
        text(draw, (x, y), current, size, weight, color)
        y += int(size * 1.4)
    return y


def box(draw, bounds, fill=WHITE, outline=BORDER, radius=9):
    draw.rounded_rectangle(bounds, radius=radius, fill=fill, outline=outline, width=1)


def check(draw, x, y):
    draw.line([(x, y+8), (x+6, y+14), (x+18, y)], fill=ACCENT, width=3)


def button(draw, x, y, label, done=False):
    w = int(draw.textlength(label, font=font(20, 600))) + 36
    box(draw, (x, y, x+w, y+44), TINT if done else ACCENT, TINT if done else ACCENT)
    text(draw, (x+18, y+11), label, 20, 600, GREEN if done else WHITE)
    return (x+w/2, y+22)


def field(draw, x, y, w, label, value):
    text(draw, (x, y), label, 17, 600, MUTED)
    box(draw, (x, y+26, x+w, y+71))
    text(draw, (x+13, y+38), value, 20, width=w-26)


@lru_cache(maxsize=1)
def mark():
    image = Image.open(ROOT / 'public/brand/sendipides-mark.png').convert('RGBA')
    image.thumbnail((26, 30), Image.Resampling.LANCZOS)
    return image


def base(c, scene):
    image = Image.new('RGB', SIZE, CANVAS)
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 1160, 63), fill=INK)
    box(draw, (25, 12, 64, 51), WHITE, WHITE, 8)
    logo = mark()
    image.paste(logo, (44-logo.width//2, 31-logo.height//2), logo)
    text(draw, (77, 21), 'sendípides', 22, 700, WHITE, 'plus-jakarta-sans')
    text(draw, (240, 22), 'Estudio Sur', 21, 600, WHITE)
    text(draw, (365, 24), '/  ' + c['areas'][scene], 18, 400, '#D6E2DC')
    text(draw, (980, 25), c['sample'], 17, 400, '#D6E2DC', width=155)
    draw.rectangle((0, 64, 1160, 169), fill=GREEN)
    text(draw, (34, 78), c['steps'][scene], 16, 600, '#B3E2CA')
    text(draw, (34, 108), c['captions'][scene], 24, 600, WHITE, width=1092)
    text(draw, (34, 193), c['titles'][scene], 30, 600, width=1092)
    return image


def scene_image(c, scene, state):
    image = base(c, scene)
    draw = ImageDraw.Draw(image)
    target = (1030, 552)
    if scene == 0:
        text(draw, (34, 242), c['own'], 20, color=MUTED)
        for i, provider in enumerate(c['providers']):
            x = 34+i*368
            box(draw, (x, 291, x+354, 370), TINT if i == 1 else WHITE, ACCENT if i == 1 else BORDER)
            draw.ellipse((x+18, 318, x+36, 336), outline=ACCENT if i == 1 else MUTED, width=2)
            if i == 1:
                draw.ellipse((x+23, 323, x+31, 331), fill=ACCENT)
            text(draw, (x+50, 319), provider, 22, 600)
        field(draw, 34, 402, 710, c['connection'], 'sofia@estudiosur.example')
        if state:
            box(draw, (777, 428, 1126, 473), TINT, '#B3E2CA')
            check(draw, 806, 441)
            text(draw, (837, 440), c['connected'], 20, 600, GREEN)
        target = button(draw, 34, 524, c['connected'] if state else c['connect'], bool(state))
    elif scene == 1:
        field(draw, 34, 244, 450, c['sequence'], c['campaign'])
        field(draw, 508, 244, 618, c['source'], c['source_value'])
        text(draw, (34, 333), c['file'], 18, 600, MUTED)
        text(draw, (34, 361), c['mapping'], 18, color=MUTED, width=1092)
        box(draw, (34, 398, 1126, 536))
        draw.rectangle((35, 399, 1125, 432), fill=TINT)
        for x, label in zip((53, 533, 824), c['columns']):
            text(draw, (x, 407), label, 18, 600, GREEN)
        for row, (email, name, company) in enumerate([
            ('lucia@austral.example', 'Lucía', 'Austral'),
            ('mateo@delta.example', 'Mateo', 'Delta'),
            ('ana@norte.example', 'Ana', 'Norte'),
        ]):
            y = 442+row*31
            for x, value in zip((53, 533, 824), (email, name, company)):
                text(draw, (x, y), value, 19)
        target = button(draw, 34, 548, c['imported'] if state else c['import'], bool(state))
    elif scene == 2:
        field(draw, 34, 246, 536, c['subject'], c['subject_value'])
        text(draw, (34, 338), c['message'], 17, 600, MUTED)
        box(draw, (34, 365, 570, 519), outline=ACCENT)
        paragraph(draw, (49, 382), c['email'][:state], 504, 21)
        box(draw, (598, 246, 1126, 519))
        text(draw, (618, 267), c['preview'], 18, 600, MUTED)
        draw.line((618, 305, 1106, 305), fill=BORDER)
        text(draw, (618, 324), c['preview_subject'], 23, 600)
        paragraph(draw, (618, 372), c['preview_message'], 480, 21)
        target = button(draw, 34, 548, c['saved'] if state == len(c['email']) else c['save'], state == len(c['email']))
    elif scene == 3:
        box(draw, (34, 245, 620, 521))
        text(draw, (54, 265), c['followup'], 23, 600)
        box(draw, (425, 258, 600, 299), TINT, TINT)
        text(draw, (440, 269), c['wait'], 18, 600, GREEN)
        paragraph(draw, (54, 332), c['followup_message'], 530, 23)
        draw.line((54, 433, 600, 433), fill=BORDER)
        text(draw, (54, 462), c['schedule'], 20, color=MUTED)
        box(draw, (644, 245, 1126, 521))
        text(draw, (664, 268), c['limits'], 23, 600)
        for y, email in [(323, 'sofia@estudiosur.example'), (408, 'ventas@estudiosur.example')]:
            text(draw, (664, y), email, 20)
            text(draw, (664, y+30), c['per_day'], 19, 500, GREEN, 'jetbrains-mono')
        text(draw, (664, 484), c['limit_note'], 16, color=MUTED)
        target = button(draw, 34, 548, c['sequence_saved'] if state else c['save_sequence'], bool(state))
    else:
        box(draw, (34, 246, 306, 592))
        text(draw, (51, 266), c['conversations'], 20, 600)
        box(draw, (45, 307, 295, 397), TINT, TINT)
        text(draw, (60, 325), 'Lucía Acosta', 21, 600)
        text(draw, (60, 360), c['preview_subject'], 17, color=MUTED, width=224)
        text(draw, (60, 432), 'Mateo · Delta', 19, color=MUTED)
        text(draw, (60, 480), 'Ana · Norte', 19, color=MUTED)
        box(draw, (326, 246, 1126, 592))
        text(draw, (347, 266), c['reply_subject'], 24, 600)
        text(draw, (347, 307), 'Lucía Acosta · ' + c['received'], 16, 600, MUTED)
        draw.line((347, 338, 1105, 338), fill=BORDER)
        paragraph(draw, (347, 357), c['incoming'], 749, 22)
        if scene == 4:
            text(draw, (347, 432), 'sofia@estudiosur.example', 19, color=MUTED)
            target = button(draw, 347, 531, c['reply'])
        else:
            text(draw, (347, 411), c['from'] + ': sofia@estudiosur.example', 17, color=MUTED)
            box(draw, (347, 441, 1105, 520), TINT if scene == 6 else CANVAS, '#B3E2CA' if scene == 6 else ACCENT)
            paragraph(draw, (361, 454), c['outgoing'] if scene == 6 else c['outgoing'][:state], 728, 21)
            if scene == 6:
                check(draw, 347, 540)
                text(draw, (377, 538), c['sent'], 19, 600, GREEN)
                text(draw, (347, 568), c['shared'], 16, color=MUTED)
            else:
                target = button(draw, 347, 531, c['send'])
    return image, target


def state_at(c, scene, seconds):
    if scene in (2, 5):
        message = c['email' if scene == 2 else 'outgoing']
        return min(len(message), int(max(0, seconds-0.6)/4.5*len(message)))
    return int(seconds >= DURATIONS[scene]-2)


def decorate(image, scene, seconds, target, cursor=True):
    image = image.copy()
    draw = ImageDraw.Draw(image)
    for i, duration in enumerate(DURATIONS):
        x = 34+i*157
        draw.rounded_rectangle((x, 151, x+145, 156), radius=2, fill='#475D54')
        progress = 1 if i < scene or (scene == i == 6 and seconds >= duration-1) else min(1, seconds/duration) if i == scene else 0
        if progress:
            draw.rounded_rectangle((x, 151, x+max(3, int(145*progress)), 156), radius=2, fill='#5EE8A5')
    if cursor and scene != 6:
        # A gentle movement toward the action, followed by a visible click cue.
        fraction = max(0, min(1, (seconds-(DURATIONS[scene]-3))/0.7))
        ease = fraction*fraction*(3-2*fraction)
        x, y = (980+(target[0]-980)*ease, 490+(target[1]-490)*ease)
        if DURATIONS[scene]-2.3 < seconds < DURATIONS[scene]-1.9:
            draw.ellipse((x-16, y-16, x+16, y+16), outline=ACCENT, width=2)
        points = [(x, y), (x+2, y+24), (x+8, y+18), (x+14, y+29), (x+19, y+26), (x+12, y+15), (x+22, y+14)]
        draw.polygon(points, fill=WHITE, outline=INK, width=2)
    return image


def validate_copy():
    spanish = json.dumps(COPY['es'], ensure_ascii=False)
    voseo = r'\b(?:vos|elegí|vinculá|importá|prepará|escribí|revisá|podés|tenés|conectá|registrá|definí|leé|respondé|abrí|programá|activá|usá|seguí|cambiá|mantené|mirá|hacé|querés|sabés|sos|decidí|agregá|seleccioná|completá|enviá|guardá|probá|empezá)\b'
    assert not re.search(voseo, spanish, re.IGNORECASE), 'Spanish copy contains voseo'
    assert not re.search(r'MiSender|Warmup P2P', json.dumps(COPY), re.IGNORECASE)
    assert CONTENT_BOTTOM <= SIZE[1]-60


def render(lang, output, review):
    c = COPY[lang]
    poster, target = scene_image(c, 1, 0)
    decorate(poster, 1, 3, target, cursor=False).save(output / f'inbox-{lang}.webp', quality=94, method=6)
    samples = []
    # Render representative scenes before encoding; overflow is a hard error.
    for scene, duration in enumerate(DURATIONS):
        seconds = duration-1
        frame, target = scene_image(c, scene, state_at(c, scene, seconds))
        samples.append(decorate(frame, scene, seconds, target, cursor=False))
    if review:
        review.mkdir(parents=True, exist_ok=True)
        for scene, sample in enumerate(samples):
            sample.save(review / f'{lang}-scene-{scene+1}.png')
    with tempfile.TemporaryDirectory(prefix='sendipides-inbox-') as tmp:
        destination = Path(tmp) / f'inbox-{lang}.mp4'
        log = Path(tmp) / 'ffmpeg.log'
        with log.open('wb') as errors:
            process = subprocess.Popen([
                'ffmpeg', '-hide_banner', '-loglevel', 'error', '-y',
                '-f', 'rawvideo', '-pixel_format', 'rgb24', '-video_size', '1160x682',
                '-framerate', str(FPS), '-i', '-', '-an', '-c:v', 'libx264',
                '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
                '-movflags', '+faststart', '-metadata', f'language={lang}',
                str(destination),
            ], stdin=subprocess.PIPE, stderr=errors)
            try:
                for scene, duration in enumerate(DURATIONS):
                    cached_state = None
                    for frame_number in range(duration*FPS):
                        seconds = frame_number/FPS
                        state = state_at(c, scene, seconds)
                        if state != cached_state:
                            frame, target = scene_image(c, scene, state)
                            cached_state = state
                        rendered = decorate(frame, scene, seconds, target)
                        process.stdin.write(rendered.tobytes())
                    print(f'{lang}: scene {scene+1}/{len(DURATIONS)} rendered', flush=True)
                process.stdin.close()
                code = process.wait()
                if code:
                    raise RuntimeError(log.read_text())
            except BaseException:
                process.kill()
                process.wait()
                raise
        (output / destination.name).write_bytes(destination.read_bytes())
    print(f'{lang}: 1160x682, {sum(DURATIONS)}s, {FPS}fps, H.264 + WebP', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--language', choices=['es', 'en', 'both'], default='both')
    parser.add_argument('--output-dir', type=Path, default=ROOT / 'public/landing')
    parser.add_argument('--review-dir', type=Path)
    args = parser.parse_args()
    validate_copy()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    for lang in ['es', 'en'] if args.language == 'both' else [args.language]:
        render(lang, args.output_dir, args.review_dir)


if __name__ == '__main__':
    main()
