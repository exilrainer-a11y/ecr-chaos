"""Erzeugt die Webseite (web/index.html + web/game.js) aus der Spiel-Datei.

Aufruf: python3 tools/build-web.py tools/spiel.html

- Schriften kommen aus web/fonts/ statt von Google (kein Datenabfluss an Dritte).
- Der Spielcode liegt in web/game.js, damit die Sicherheitsregel (Content-Security-Policy)
  nur Code von der eigenen Seite erlaubt und keine eingebetteten Skripte.
"""
import re
import sys
import pathlib

src = pathlib.Path(sys.argv[1]).read_text()
root = pathlib.Path(__file__).resolve().parent.parent

# Google-Fonts-Links entfernen
src = re.sub(r'<link rel="preconnect" href="https://fonts\.googleapis\.com">\n?', '', src)
src = re.sub(r'<link rel="stylesheet" href="https://fonts\.googleapis\.com[^"]*">\n?', '', src)
assert 'fonts.googleapis' not in src and 'fonts.gstatic' not in src, 'Noch Google-Fonts-Verweise übrig'

# Das Spiel-Skript herauslösen
scripts = list(re.finditer(r'<script>([\s\S]*?)</script>', src))
assert len(scripts) == 1, f'Erwartet genau ein Skript, gefunden: {len(scripts)}'
game = scripts[0].group(1)
src = src[:scripts[0].start()] + '<script src="game.js"></script>' + src[scripts[0].end():]
game += '\nif("serviceWorker" in navigator){navigator.serviceWorker.register("sw.js").catch(()=>{});}\n'
(root / 'web' / 'game.js').write_text(game)

CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; "
       "worker-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'")

FONTS = [('Barlow Condensed', 'barlow-condensed', (500, 600, 700)),
         ('Barlow', 'barlow', (400, 500, 600)),
         ('JetBrains Mono', 'jetbrains-mono', (500,))]
faces = ''.join(
    f'@font-face{{font-family:"{fam}";font-style:normal;font-weight:{w};font-display:swap;'
    f'src:url(fonts/{slug}-latin-{w}-normal.woff2) format("woff2")}}\n'
    for fam, slug, weights in FONTS for w in weights)

head = f'''<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="{CSP}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#e0661b">
<meta name="description" content="ECR – Experten für Chaos und Rambazamba. Das Aufbauspiel für Labor, Prüffeld und Funktionslabor.">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<style>
{faces}*,*::before,*::after{{box-sizing:border-box}}:root{{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}}body{{margin:0}}img{{max-width:100%}}[hidden]{{display:none!important}}
</style>
'''
i = src.index('</style>') + len('</style>')
out = head + src[:i] + '\n</head>\n<body>\n' + src[i:] + '\n</body>\n</html>\n'
(root / 'web' / 'index.html').write_text(out)
print('web/index.html und web/game.js aktualisiert')
