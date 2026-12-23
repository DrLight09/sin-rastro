#!/usr/bin/env python3
"""Compila src/ en un único HTML (docs/index.html + docs/sw.js + manifest e iconos).

Uso:  python3 build.py
Orden de los scripts: librerías y motores (manifest.json) → core/*.js → modules/*.js → librerías tipo módulo.
Los archivos de modules/ que empiezan por «_» (plantillas) no se incluyen.
"""
import json, glob, os, sys, re, shutil, hashlib, subprocess
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'src')
rd = lambda p: open(os.path.join(R, p), encoding='utf-8').read()

def script(attrs, code):
    return '<script%s>%s</script>\n' % (' ' + attrs if attrs else '', code)

# Módulos ES empaquetados: cada paquete se inserta justo antes del script de core/ indicado.
BUNDLES = {'01-ui.js': 'shared', '23-elegir.js': 'visor'}

def bundles():
    try:
        r = subprocess.run(['node', os.path.join(os.path.dirname(R), 'tools', 'bundle.mjs')], capture_output=True, encoding='utf-8')
    except FileNotFoundError:
        sys.exit('No encuentro Node.js. Instálalo (versión 20 o posterior) y ejecuta «npm install».')
    if r.returncode:
        sys.exit('No pude empaquetar los módulos (¿falta «npm install»?):\n' + r.stderr)
    return json.loads(r.stdout)

def build(with_new=True):
    sheets = sorted(glob.glob(os.path.join(R, 'styles', '*.css')))
    if with_new: sheets += sorted(glob.glob(os.path.join(R, 'features', '**', '*.css'), recursive=True))
    css = ''.join(rd(os.path.relpath(p, R)) for p in sheets if with_new or '00-base' in p)
    out = rd('head.html') + '<style>\n' + css + '</style>' + rd('body.html')
    man = json.load(open(os.path.join(R, 'manifest.json'), encoding='utf-8'))
    classic = [m for m in man if 'module' not in m['attrs']]
    modules = [m for m in man if 'module' in m['attrs']]
    for m in classic: out += script(m['attrs'], rd(m['file']))
    if with_new:
        esm = bundles()
        for d in ('core', 'modules'):
            for p in sorted(glob.glob(os.path.join(R, d, '*.js'))):
                if os.path.basename(p).startswith('_'): continue
                name = BUNDLES.get(os.path.basename(p)) if d == 'core' else None
                if name: out += script('', esm[name])
                out += script('', open(p, encoding='utf-8').read())
    for m in modules: out += script(m['attrs'], rd(m['file']))
    out += rd('tail.html')
    logo = rd('pwa/icons/icon.svg')
    logo = logo.replace('id="g"', 'id="lg"').replace('url(#g)', 'url(#lg)')     # id propio: la página ya tiene otros SVG
    return out.replace('{{LOGO}}', logo)

if __name__ == '__main__':
    html = build(with_new='--legacy' not in sys.argv)
    dest = os.path.join(os.path.dirname(R), 'docs', 'index.html')
    if '--legacy' in sys.argv: dest = '/tmp/legacy-check.html'
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    open(dest, 'w', encoding='utf-8', newline='\n').write(html)
    if '--legacy' not in sys.argv:        # PWA: manifest, service worker (con versión = huella del HTML) e iconos
        out = os.path.dirname(dest)
        build_id = hashlib.sha1(html.encode('utf-8')).hexdigest()[:10]
        open(os.path.join(out, 'sw.js'), 'w', encoding='utf-8', newline='\n').write(rd('pwa/sw.js').replace('__BUILD__', build_id))
        shutil.copy(os.path.join(R, 'pwa', 'manifest.webmanifest'), out)
        shutil.copytree(os.path.join(R, 'pwa', 'icons'), os.path.join(out, 'icons'), ignore=shutil.ignore_patterns('icon-maskable.svg'), dirs_exist_ok=True)   # copia encima: en Windows/OneDrive borrar la carpeta falla
        open(os.path.join(out, '.nojekyll'), 'w').close()
        print('PWA: sw.js versión', build_id)
    print('OK →', dest, '(%d KB)' % (len(html) // 1024))
