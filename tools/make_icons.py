#!/usr/bin/env python3
"""Genera los iconos de Adentro (PWA y APK). Necesita Playwright."""
import glob, os
from playwright.sync_api import sync_playwright
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
def svg(r=None, k=.81, fg=True, view='0 0 108 108'):
    back = '' if r is None else f'<rect x="{view.split()[0]}" y="{view.split()[1]}" width="{view.split()[2]}" height="{view.split()[3]}" rx="{r}" fill="#24215A"/>'
    mark = f'<g transform="translate(54 54) scale({k}) translate(-49 -54)" fill="none" stroke="#F4F1EA" stroke-width="13" stroke-linecap="round"><rect x="26" y="30" width="46" height="48" rx="21"/><path d="M72 30V78"/><circle cx="49" cy="54" r="7.5" fill="#FF6B4A" stroke="none"/></g>' if fg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}">{back}{mark}</svg>'
V = '18 18 72 72'
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page()
    def png(path, n, s):
        os.makedirs(os.path.dirname(path), exist_ok=True); page.set_viewport_size({'width': n, 'height': n})
        page.set_content('<body style="margin:0">' + s.replace('<svg ', f'<svg width="{n}" height="{n}" ', 1)); page.screenshot(path=path, omit_background=True)
    for d in {os.path.dirname(f) for f in glob.glob('**/icon-512.png', recursive=True) if 'node_modules' not in f}:
        open(d + '/icon.svg', 'w').write(svg(16, view=V))
        for name, n, s in [('icon-192', 192, svg(16, view=V)), ('icon-512', 512, svg(16, view=V)), ('favicon-32', 32, svg(16, view=V)), ('apple-touch-icon', 180, svg(0, view=V)), ('icon-maskable-512', 512, svg(0))]:
            png(f'{d}/{name}.png', n, s)
    for dens, k in [('mdpi', 1), ('hdpi', 1.5), ('xhdpi', 2), ('xxhdpi', 3), ('xxxhdpi', 4)]:
        d = f'apk/res/mipmap-{dens}'
        png(d + '/ic_launcher.png', int(48 * k), svg(16, view=V)); png(d + '/ic_launcher_round.png', int(48 * k), svg(36, view=V))
        png(d + '/ic_bg.png', int(108 * k), svg(0, fg=False)); png(d + '/ic_fg.png', int(108 * k), svg())
        png(d + '/ic_mono.png', int(108 * k), svg().replace('#FF6B4A', '#fff').replace('#F4F1EA', '#fff'))
    b.close()
