#!/usr/bin/env python3
"""Genera el logo (SVG) y los iconos PNG de la PWA en src/pwa/. Necesita Playwright (solo para rasterizar)."""
import os
from playwright.sync_api import sync_playwright
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'pwa')
GREEN, GREEN_D, PAPER, TINT = '#1d5a47', '#144234', '#fffdf8', '#cfe3d8'

def squares():
    """Parte inferior de la hoja deshaciéndose en cuadritos: «sin rastro»."""
    out, seed = [], 7
    for r in range(4):
        for c in range(8):
            seed = (seed * 1103515245 + 12345) & 0x7fffffff
            if (seed % 100) / 100 < 0.92 - r * 0.24 - c * 0.012:
                s = 22 - r * 3
                x, y = 148 + c * 27 + (21 - s) / 2, 308 + r * 27 + (21 - s) / 2
                out.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{s}" height="{s}" rx="3" fill="{PAPER}" opacity="{1 - r * 0.2:.2f}"/>')
    return '\n    '.join(out)

def glyph():
    return f'''<path d="M148 104H308L364 160V300H148Z" fill="{PAPER}"/>
    <path d="M308 104V160H364Z" fill="{TINT}"/>
    <rect x="172" y="196" width="120" height="14" rx="7" fill="{GREEN}" opacity=".32"/>
    <rect x="172" y="232" width="168" height="14" rx="7" fill="{GREEN}" opacity=".32"/>
    <rect x="172" y="268" width="92" height="14" rx="7" fill="{GREEN}" opacity=".32"/>
    {squares()}'''

def svg(kind):
    defs = f'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#25785c"/><stop offset="1" stop-color="{GREEN_D}"/></linearGradient></defs>'
    if kind == 'maskable':   # sin esquinas redondeadas y con el dibujo dentro de la zona segura (~66 %)
        body = f'<rect width="512" height="512" fill="url(#g)"/><g transform="translate(256 256) scale(.95) translate(-256 -256)">{glyph()}</g>'
    else:
        body = f'<rect width="512" height="512" rx="112" fill="url(#g)"/>{glyph()}'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Sin rastro">{defs}{body}</svg>'

def main():
    open(f'{OUT}/icons/icon.svg', 'w').write(svg('any'))
    open(f'{OUT}/icons/icon-maskable.svg', 'w').write(svg('maskable'))
    jobs = [('icon-192.png', 192, 'any'), ('icon-512.png', 512, 'any'), ('icon-maskable-512.png', 512, 'maskable'),
            ('apple-touch-icon.png', 180, 'maskable'), ('favicon-32.png', 32, 'any')]
    with sync_playwright() as p:
        b = p.chromium.launch(); 
        for name, size, kind in jobs:
            pg = b.new_page(viewport={'width': size, 'height': size}, device_scale_factor=1)
            pg.set_content(f'<style>html,body{{margin:0;background:transparent}}svg{{display:block;width:{size}px;height:{size}px}}</style>' + svg(kind))
            pg.screenshot(path=f'{OUT}/icons/{name}', omit_background=True); pg.close()
        b.close()
    print('iconos listos en', os.path.abspath(OUT))
main()
