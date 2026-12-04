"""Erzeugt web/index.html aus der Spiel-Datei (Artifact-Fassung ohne <html>/<head>).
Aufruf: python3 tools/build-web.py PFAD/ZUR/spiel.html"""
import sys, pathlib
src = pathlib.Path(sys.argv[1]).read_text()
head = '''<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#e0661b">
<meta name="description" content="ECR – Experten für Chaos und Rambazamba. Das Aufbauspiel für Labor, Prüffeld und Funktionslabor.">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<style>*,*::before,*::after{box-sizing:border-box}:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>
'''
i = src.index('</style>') + len('</style>')
out = head + src[:i] + '\n</head>\n<body>\n' + src[i:] + '''
<script>if("serviceWorker" in navigator){navigator.serviceWorker.register("sw.js").catch(()=>{});}</script>
</body>
</html>
'''
root = pathlib.Path(__file__).resolve().parent.parent
(root / 'web' / 'index.html').write_text(out)
print('web/index.html aktualisiert')
