import asyncio, base64, sys
from playwright.async_api import async_playwright
def b64(p): return base64.b64encode(open(p, 'rb').read()).decode()
CARDS = [
 dict(out='/home/claude/apron-public/docs/social-preview.png', logo='/home/claude/apron-public/app/web/favicon.svg', shot='/home/claude/apron-public/docs/screenshots/recipes.png',
      name='<span style="color:#B8860B">AI</span>pron', tag='Recipes, pantry, meal plans and one shopping list for the whole house.',
      chips=['Self-hosted', 'Docker', 'Optional AI'], url='github.com/distantsoil/AIpron',
      bg='#F6F5F1', ink='#1C201E', mute='#5F665F', pri='#1F5C43', accent='#C99A1F', chipbg='#E3EEE7', frame='#FFFFFF'),
 dict(out='/home/claude/shaiker/docs/social-preview.png', logo='/home/claude/shaiker/app/web/favicon.svg', shot='/home/claude/shaiker/docs/screenshots/cocktails.png',
      name='sh<span style="color:#EBA43C">AI</span>ker', tag='Your home bar, ranked by what is on the shelf. Smart swaps, house syrups and party lists.',
      chips=['Self-hosted', '252 cocktails', 'Zero-proof too'], url='github.com/distantsoil/shaiker',
      bg='#0C1317', ink='#E9EEF0', mute='#93A1A8', pri='#63C6CF', accent='#EBA43C', chipbg='#12333A', frame='#141D23'),
]
HTML = '''<html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700&family=Instrument+Sans:wght@500;600&display=swap">
<style>*{{box-sizing:border-box;margin:0}}body{{width:1280px;height:640px;background:{bg};font-family:'Instrument Sans',sans-serif;color:{ink};overflow:hidden;position:relative}}
.l{{position:absolute;left:72px;top:0;bottom:0;width:560px;display:flex;flex-direction:column;justify-content:center;gap:26px}}
.brand{{display:flex;align-items:center;gap:22px}}.brand img{{width:96px;height:96px}}
h1{{font-family:'Bricolage Grotesque',sans-serif;font-size:104px;line-height:1;letter-spacing:-2px}}
p{{font-size:31px;line-height:1.3;color:{mute};max-width:540px}}
.chips{{display:flex;gap:12px}}.chips span{{background:{chipbg};color:{pri};font-weight:600;font-size:22px;padding:10px 18px;border-radius:999px}}
.url{{font-size:21px;color:{mute};font-weight:500}}.bar{{position:absolute;left:0;top:0;bottom:0;width:14px;background:{accent}}}
.shot{{position:absolute;left:690px;top:70px;width:760px;border-radius:22px;overflow:hidden;box-shadow:0 30px 70px rgba(0,0,0,.28);border:10px solid {frame}}}
.shot img{{width:100%;display:block}}</style></head><body><div class="bar"></div>
<div class="l"><div class="brand"><img src="data:image/svg+xml;base64,{logo}"><h1>{name}</h1></div><p>{tag}</p>
<div class="chips">{chips}</div><div class="url">{url}</div></div>
<div class="shot"><img src="data:image/png;base64,{shot}"></div></body></html>'''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome'); pg = await b.new_page(viewport={'width': 1280, 'height': 640})
        for c in CARDS:
            html = HTML.format(**{**c, 'logo': b64(c['logo']), 'shot': b64(c['shot']), 'chips': ''.join(f'<span>{x}</span>' for x in c['chips'])})
            await pg.set_content(html); await pg.wait_for_timeout(1500); await pg.evaluate('document.fonts.ready')
            await pg.screenshot(path=c['out']); print(c['out'])
        await b.close()
asyncio.run(main())
