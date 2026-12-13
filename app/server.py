"""AIpron: recipe database, pantry, meal planning and shopping lists.
Web UI (/), JSON API (/api/*) and an MCP endpoint (/mcp) share one engine.
Recipes live as JSON files in /data/recipes (source of truth); pantry, plan and list state live in /data/state.db."""
import os, socket, json, re, glob, sqlite3, threading, time, itertools
from mcp.server.fastmcp import FastMCP
from starlette.responses import JSONResponse, FileResponse, Response
from starlette.staticfiles import StaticFiles

DATA = os.environ.get('APRON_DATA', '/data')
WEB = os.environ.get('APRON_WEB', '/app/web')
CARDS = os.environ.get('APRON_CARDS', '/cards')
RDIR, IMG = f'{DATA}/recipes', f'{DATA}/img'
TZNAME = os.environ.get('TZ') or 'UTC'
STAPLES = {'salt', 'pepper', 'olive oil', 'water', 'black pepper', 'kosher salt', 'cooking oil', 'vegetable oil'}
LOCK = threading.Lock()

try:
    from mcp.server.transport_security import TransportSecuritySettings
    mcp = FastMCP('apron', host='0.0.0.0', port=8000, stateless_http=True,
                  transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False))
except Exception:
    mcp = FastMCP('apron', host='0.0.0.0', port=8000, stateless_http=True)

# ---------- data ----------
def basic_id(n):
    """Sauces and blends: 901-999 for the first 99 (keeps existing links), then 90100+ so they never meet recipe ids."""
    return 900 + n if n <= 99 else 90000 + n

def jload(p, d=None):
    try:
        return json.load(open(p))
    except Exception:
        return d

ALIASES, AISLES, R, KIT, PKG, CAT = {}, {}, {}, {}, {}, {}
CATALOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'catalog', 'ingredients.json')

def canon(name):
    n = re.sub(r'\s+', ' ', (name or '').strip().lower())
    return ALIASES.get(n, n)

def expand(c):
    """Kit-only items (blends, premixed sauces, aromatics packs) -> what you actually buy at a store."""
    k = KIT.get(c)
    return [canon(h) for h in k['home']] if k else [c]

def load():
    global ALIASES, AISLES, R, KIT, PKG, CAT
    ALIASES = jload(f'{DATA}/aliases.json', {}) or {}
    AISLES = jload(f'{DATA}/aisles.json', {}) or {}
    KIT = jload(f'{DATA}/kit_map.json', {}) or {}
    PKG = jload(f'{DATA}/packages.json', {}) or {}
    # Built-in starter catalog (names, types, aisles, shelf life, pack sizes). The household's own files win:
    # a catalog name never renames anything they already use, it only fills gaps.
    CAT = jload(CATALOG, {}) or {}
    # Names the recipes already use. A catalog group (a name plus its other names) adopts the recipes' name, so
    # typing "cumin" lands on the recipes' "ground cumin". Names the recipes use are never renamed.
    used = set(ALIASES.values()) | set(PKG) | set(AISLES)
    for f in glob.glob(f'{RDIR}/*.json'):
        used |= {(i.get('canonical') or i.get('name') or '').strip().lower() for i in (jload(f, {}) or {}).get('ingredients', [])}
    used |= {(i.get('canonical') or i.get('name') or '').strip().lower() for b in (jload(f'{DATA}/basics.json', []) or []) for i in b.get('ingredients', [])}
    used.discard('')
    cat_alias, cat_target = {}, {}
    for n, e in CAT.items():
        group = [n] + e.get('aka', [])
        inuse = [x for x in group if x in used]
        target = n if n in inuse else (inuse[0] if inuse else n)
        cat_target[n] = target
        for a in group:
            cat_alias[a] = a if a in inuse else target
    ALIASES = {**{x: x for x in used}, **cat_alias, **ALIASES}
    AISLES = {**{cat_target[n]: e['aisle'] for n, e in CAT.items()}, **{n: e['aisle'] for n, e in CAT.items()}, **AISLES}
    PKG = {**{k: {**e.get('pack', {}), 'shelf_days': e['shelf_days']} for n, e in CAT.items() for k in {n, cat_target[n]}}, **PKG}
    out = {}
    for p in sorted(glob.glob(f'{RDIR}/*.json')):
        r = jload(p)
        if not r or not r.get('title'):
            continue
        r['id'] = int(r.get('id') or r.get('seq'))
        for i in r.get('ingredients', []):
            i['canonical'] = canon(i.get('canonical') or i.get('name'))
        r['needs'] = sorted({h for i in r.get('ingredients', []) if i.get('group', 'main') == 'main'
                             for h in expand(i['canonical']) if h not in STAPLES})
        out[r['id']] = r
    for n, b in enumerate(jload(f'{DATA}/basics.json', []) or [], 1):
        rid = basic_id(n)
        ings = [{'name': i.get('name'), 'canonical': canon(i.get('canonical') or i.get('name')), 'qty_2': i.get('qty'),
                 'qty_4': round(i['qty'] * 2, 3) if isinstance(i.get('qty'), (int, float)) else None, 'unit': i.get('unit') or '', 'group': 'main'}
                for i in b.get('ingredients', [])]
        r = {'id': rid, 'kind': 'basic', 'basic_kind': b.get('kind'), 'title': b['title'], 'subtitle': b.get('makes'),
             'source': {'card': 'From the cards', 'added': 'Added here'}.get(b.get('source'), 'Suggested home version'), 'servings': [2, 4],
             'ingredients': ings, 'steps': [{'n': 1, 'title': 'Make it', 'lines': b.get('steps', [])}],
             'notes': [b['note']] if b.get('note') else [], 'used_in': b.get('used_in', []), 'tags': ['basics', b.get('kind') or '']}
        r['needs'] = sorted({i['canonical'] for i in ings if i['canonical'] not in STAPLES})
        out[rid] = r
    R = out

def db():
    c = sqlite3.connect(f'{DATA}/state.db', timeout=10)
    c.row_factory = sqlite3.Row
    return c

def init_db():
    with db() as c:
        c.executescript('''
        create table if not exists pantry(item text primary key, place text default 'Pantry', use_soon int default 0, added text);
        create table if not exists plan(recipe_id int primary key, servings int default 2, ord int, added text);
        create table if not exists checked(item text primary key);
        create table if not exists cooked(id integer primary key autoincrement, recipe_id int, date text, rating int default 0, who text, note text);
        create table if not exists skip(item text primary key);
        create table if not exists fav(recipe_id int primary key, added text);
        create table if not exists settings(key text primary key, value text);
        create table if not exists gcal(recipe_id int primary key, day text, event_id text);
        create table if not exists extras(item text primary key, amount text, always int default 0, checked int default 0);''')
        cols = {r[1] for r in c.execute('pragma table_info(pantry)')}
        if 'qty' not in cols:
            c.execute('alter table pantry add column qty real')
            c.execute('alter table pantry add column unit text')
        if 'day' not in {r[1] for r in c.execute('pragma table_info(plan)')}:
            c.execute('alter table plan add column day text')
        if 'wk' not in {r[1] for r in c.execute('pragma table_info(plan)')}:
            c.execute('alter table plan add column wk text')

def pantry():
    with db() as c:
        out = [dict(x) for x in c.execute('select * from pantry order by place, item')]
    import datetime
    for p in out:
        p['amount'] = (fmt_qty(p['qty']) + ' ' + (p.get('unit') or '')).strip() if p.get('qty') is not None else ''
        sh = (PKG.get(p['item']) or {}).get('shelf_days')
        p['shelf_days'] = sh
        p['use_by'] = None
        if sh and sh <= 10 and p.get('added') and p.get('place') != 'Freezer':
            try:
                p['use_by'] = (datetime.date.fromisoformat(p['added'][:10]) + datetime.timedelta(days=sh)).isoformat()
            except ValueError:
                pass
    return out

def skip_set():
    with db() as c:
        return {r[0] for r in c.execute('select item from skip')}

def skip_update(add=(), remove=()):
    with LOCK, db() as c:
        for a in add:
            n = resolve(a)[0]
            if n:
                c.execute('insert or ignore into skip values(?)', (n,))
        for r in remove:
            c.execute('delete from skip where item=?', (canon(r),))
    return sorted(skip_set())

# Things you have that stand in for things a recipe asks for. need -> [(what you have, how to use it)]
DRIED = 'Dried works: use about a third as much.'
SUBS = {
    'chipotle chile paste': [('chipotle peppers in adobo', 'Mince a pepper with a spoonful of its sauce.')],
    'white cheddar cheese': [('cheddar cheese', '')],
    'monterey jack cheese': [('cheddar cheese', 'Sharper, and melts a little less smoothly.')],
    'shredded cheddar and monterey jack cheese': [('cheddar cheese', '')],
    'corn': [('canned corn', "Drain and pat dry; it won't char as much.")],
    'cooked white rice': [('long grain white rice', 'Cook it first.'), ('jasmine rice', 'Cook it first.')],
    'cooked farro': [('farro', 'Cook it first.')],
    'pearl couscous': [('couscous', 'Finer, and cooks faster.')],
    'lo mein noodles': [('udon noodles', ''), ('stir fry rice noodles', '')],
    'wonton noodles': [('udon noodles', ''), ('stir fry rice noodles', '')],
    'ramen noodles': [('udon noodles', ''), ('stir fry rice noodles', ''), ('pho noodles', '')],
    'pork roast': [('pork loin', '')],
    'sweet paprika': [('paprika', 'Same thing.')],
    'tomato paste': [('tomato sauce', 'Simmer it down first; the flavor is milder.')],
    'light brown sugar': [('brown sugar', 'Same thing, a little deeper.')],
    'brown sugar': [('light brown sugar', '')],
    'parsley': [('dried parsley', DRIED)], 'thyme': [('dried thyme', DRIED)], 'rosemary': [('dried rosemary', DRIED)],
    'sage': [('dried sage', DRIED)], 'mint': [('dried mint', DRIED)], 'dill': [('dried dill', DRIED)],
    'oregano': [('dried oregano', DRIED)], 'basil': [('dried basil', DRIED + ' Fine cooked in, not as a garnish.')],
}
SWAPS = {}

# Words that name a variety, size or labeling rather than a different ingredient, so "white onions" covers a recipe's
# "yellow onions" and "low sodium soy sauce" covers "soy sauce". Each pattern is stripped from the front of a name.
VARIETY = [r'low[- ]sodium', r'reduced[- ]sodium', r'less[- ]sodium', r'no[- ]salt[- ]added', r'organic', r'fresh', r'large',
           r'jumbo', r'extra[- ]large', r'medium', r'small', r'peeled', r'pasture[- ]raised', r'free[- ]range', r'cage[- ]free',
           r'plain', r'classic', r'original', r'brown(?= eggs?$)', r'(?:white|yellow|sweet|vidalia)(?= onions?$)',
           r'(?:green|red|yellow|orange)(?= bell peppers?$)', r'(?:hass)(?= avocados?$)']
VARIETY_RE = re.compile(r'^(?:(?:' + '|'.join(VARIETY) + r')\s+)+')

def base_form(name):
    n = VARIETY_RE.sub('', canon(name))
    return n[:-1] if n.endswith('s') and not n.endswith('ss') else n

def have_set():
    """Counts as 'have': pantry, staples, ingredients the household always leaves out, and anything a pantry item stands in for."""
    base = {canon(p['item']) for p in pantry()} | STAPLES | skip_set()
    SWAPS.clear()
    for need, opts in SUBS.items():
        if need in base:
            continue
        for item, how in opts:
            if canon(item) in base:
                SWAPS[need] = {'use': item, 'how': how}
                break
    # Same ingredient, different variety or label: a recipe's need counts as had when its plain form matches one you have.
    plain = {}
    for b in base:
        plain.setdefault(base_form(b), b)
    for r in R.values():
        for need in r.get('needs', []):
            if need in base or need in SWAPS:
                continue
            hit = plain.get(base_form(need))
            if hit and hit != need:
                SWAPS[need] = {'use': hit, 'how': ''}
    return base | set(SWAPS)

def visible():
    """Meals only: hides duplicate cards and Basics (sauces, blends)."""
    return [r for r in R.values() if not r.get('duplicate_of') and r.get('kind') != 'basic']

def basics():
    return [r for r in R.values() if r.get('kind') == 'basic']

def basic_for(canonical):
    c = (canonical or '').lower()
    if c not in KIT and not re.search(r'blend|seasoning|sauce|glaze|butter|aromatics|paste|mayo|dressing|spread|achaar|za.atar', c):
        return None
    for b in basics():
        t = b['title'].lower()
        if t == c or t.replace(' spice blend', '') == c.replace(' spice blend', '') or (len(c) > 6 and c in t):
            return b['id']
    return None

def cook_stats():
    with db() as c:
        rows = c.execute('select recipe_id, count(*), max(date), sum(rating) from cooked group by recipe_id').fetchall()
        favs = {r[0] for r in c.execute('select recipe_id from fav')}
    out = {r[0]: {'times': r[1], 'last': r[2], 'score': r[3] or 0} for r in rows}
    for f in favs:
        out.setdefault(f, {'times': 0, 'last': None, 'score': 0})['fav'] = True
    return out

def set_fav(rid, on=True):
    with LOCK, db() as c:
        if on:
            c.execute('insert or ignore into fav values(?,?)', (int(rid), time.strftime('%F')))
        else:
            c.execute('delete from fav where recipe_id=?', (int(rid),))
    return {'id': int(rid), 'fav': bool(on)}

def card(r, have=None, stats=None):
    have = have_set() if have is None else have
    st = (stats if stats is not None else cook_stats()).get(r['id'], {})
    got = [n for n in r['needs'] if n in have]
    miss = [n for n in r['needs'] if n not in have]
    return {'id': r['id'], 'title': r['title'], 'subtitle': r.get('subtitle'), 'time_min': r.get('time_min'),
            'time_max': r.get('time_max'), 'tags': r.get('tags', []), 'have': len(got), 'total': len(r['needs']),
            'missing': miss, 'pct': round(100 * len(got) / max(1, len(r['needs']))), 'swaps': {n: SWAPS[n] for n in got if n in SWAPS},
            'cooked': st.get('times', 0), 'last_cooked': st.get('last'), 'score': st.get('score', 0), 'fav': bool(st.get('fav')), 'added': r.get('source') in ('Added', 'Paprika'), 'basic': r.get('kind') == 'basic',
            'hero': f"/img/{r['id']:04d}-hero.jpg" if os.path.exists(f"{IMG}/{r['id']:04d}-hero.jpg") else None}

def fmt_qty(q):
    if q is None:
        return ''
    fr = {0.25: '¼', 0.33: '⅓', 0.333: '⅓', 0.5: '½', 0.67: '⅔', 0.667: '⅔', 0.75: '¾'}
    w, f = int(q), round(q - int(q), 3)
    s = fr.get(f) or fr.get(round(f, 2)) or (f'{f:g}'[1:] if f else '')
    return (f'{w}' if w else '') + s if s else f'{w}'

def recipe_full(r, servings=2):
    k = 'qty_4' if servings == 4 else 'qty_2'
    have = have_set()
    ings = [dict(i, qty=i.get(k), qty_text=(fmt_qty(i.get(k)) + (' ' + i['unit'] if i.get('unit') else '')).strip(),
                 have=i['canonical'] in have, swap=SWAPS.get(i['canonical'])) for i in r.get('ingredients', [])]
    steps = [dict(s, img=f"/img/{r['id']:04d}-s{s['n']}.jpg" if os.path.exists(f"{IMG}/{r['id']:04d}-s{s['n']}.jpg") else None)
             for s in r.get('steps', [])]
    sk = skip_set()
    for i in ings:
        i['skipped'] = i['canonical'] in sk
        if r.get('kind') != 'basic':
            i['basic_id'] = basic_for(i['canonical'])
        if i['canonical'] in KIT:
            i['kit'] = KIT[i['canonical']]
    with db() as c:
        hist = [dict(x) for x in c.execute('select date, rating, who, note from cooked where recipe_id=? order by date desc', (r['id'],))]
    used = [{'id': b['id'], 'title': b['title']} for b in basics() if r['id'] in (b.get('used_in') or [])]
    used_in = [{'id': x, 'title': R[x]['title']} for x in (r.get('used_in') or []) if x in R and not R[x].get('duplicate_of')]
    return dict({k2: v for k2, v in r.items() if k2 not in ('ingredients', 'steps')}, servings_selected=servings, history=hist,
                basics_used=used, used_in_recipes=used_in,
                ingredients=ings, steps=steps, related=related(r['id'], 6), card=card(r, have),
                card_pages=[f"/img/card/{r['id']:04d}-{p}.jpg" for p in (1, 2)
                            if os.path.exists(f"{IMG}/card/{r['id']:04d}-{p}.jpg")],
                card_pdf=f"/cards/{r['id']}" if r.get('card_file') else None)

def related(rid, n=6):
    r = R[rid]
    base = set(r['needs'])
    out = []
    for o in visible():
        if o['id'] == rid:
            continue
        sh = base & set(o['needs'])
        if sh:
            out.append({'id': o['id'], 'title': o['title'], 'shares': sorted(sh), 'n': len(sh)})
    return sorted(out, key=lambda x: -x['n'])[:n]

def time_ok(r, max_minutes):
    return not max_minutes or (r.get('time_max') or r.get('time_min') or 999) <= max_minutes

def search(query='', max_minutes=0, tag='', limit=100, mode=''):
    q = (query or '').lower().strip()
    words = q.split()
    have = have_set()
    stats = cook_stats()
    pool = []
    for r in (basics() if mode == 'basics' else visible()):
        if mode != 'basics' and not time_ok(r, max_minutes):
            continue
        if tag and tag.lower() not in [t.lower() for t in r.get('tags', [])]:
            continue
        pool.append(r)
    first = set()
    if words:
        # Every word must appear somewhere in the recipe's title, tags or ingredients. Optional protein swaps on a
        # card ("customized option") are left out, so "ground beef" doesn't find a pork dish that merely offers
        # beef as a swap; they only count when nothing else matches. Recipes holding the words as one phrase
        # ("ground beef" inside one ingredient) are listed first.
        def units(r, opts):
            ing = [i for i in r.get('ingredients', []) if str(i.get('group') or '').startswith('option:') == opts]
            u = [] if opts else [r['title'], r.get('subtitle') or ''] + list(r.get('tags', []))
            return [' '.join(x.lower().split()) for x in u + [i['canonical'] + ' ' + (i.get('name') or '') for i in ing]]
        phrase = ' '.join(words)
        loose = lambda us: all(any(w in u for u in us) for w in words)
        hit = [r for r in pool if loose(units(r, False))]
        if not hit:
            hit = [r for r in pool if loose(units(r, False) + units(r, True))]
        pool = hit
        first = {r['id'] for r in pool if any(phrase in u for u in units(r, False) + units(r, True))}
    res = []
    for r in pool:
        c = card(r, have, stats)
        if mode == 'favorites' and not (c['fav'] or c['score'] > 0):
            continue
        if mode == 'new' and c['cooked']:
            continue
        res.append(c)
    res.sort(key=lambda c: (c['id'] not in first, -c['pct'], c['time_max'] or 999))
    if mode == 'favorites':
        res.sort(key=lambda c: (not c['fav'], -c['score'], -c['cooked']))
    return res[:limit]

def can_make(max_missing=0, max_minutes=0):
    have = have_set()
    stats = cook_stats()
    out = [card(r, have, stats) for r in visible() if time_ok(r, max_minutes)]
    out = [c for c in out if len(c['missing']) <= max_missing]
    return sorted(out, key=lambda c: (len(c['missing']), c['time_max'] or 999))

def ingredient_index():
    idx = {}
    for r in visible():
        for n in r['needs']:
            idx.setdefault(n, []).append(r['id'])
    return idx

def aisle(n):
    if n in AISLES:
        return AISLES[n]
    if re.search(r'powder|dried|ground |paprika|seed|peppercorn|cumin|oregano|thyme|cinnamon|cayenne|chile flakes|red pepper flakes|sumac', n):
        return 'Spices & blends'
    if re.search(r'parsley|cilantro|basil|mint|tomatillo|pepper$|onion|lime|lemon', n):
        return 'Produce'
    return 'Other'

PLACE = {'Meat & seafood': 'Fridge', 'Produce': 'Fridge', 'Dairy & eggs': 'Fridge', 'Frozen': 'Freezer'}

def pkg_for(n, unit):
    p = PKG.get(n)
    return p if p and p.get('size') and (p.get('unit') or '') == (unit or '') else None

def ingredient_type(n):
    """Catalog type (spice, herb, vegetable, meat, dairy...) for an ingredient name, or None."""
    e = CAT.get(n) or CAT.get(ALIASES.get(n, ''))
    return e['type'] if e else None

def setting(k, v=None):
    with db() as c:
        if v is not None:
            c.execute('insert into settings values(?,?) on conflict(key) do update set value=excluded.value', (k, v))
            return v
        r = c.execute('select value from settings where key=?', (k,)).fetchone()
        return r[0] if r else None

def buy_windows(days, shelf, today):
    """Meal dates for one item + its shelf life -> shopping trips. Bought on B, good until B+shelf; meal on D needs
    D-shelf <= B <= D. Greedy clusters of meals that one purchase can cover."""
    import datetime
    ds = sorted(datetime.date.fromisoformat(d) for d in days)
    trips, cur = [], []
    for d in ds:
        if cur and (d - cur[0]).days > shelf:
            trips.append(cur)
            cur = []
        cur.append(d)
    if cur:
        trips.append(cur)
    out = []
    for t in trips:
        frm = max(t[-1] - datetime.timedelta(days=shelf), today)
        out.append({'from': frm.isoformat(), 'by': t[0].isoformat(), 'later': frm > today, 'meal_days': [d.isoformat() for d in t]})
    return out

def shopping_list(recipe_ids, servings=2, skip_pantry=True, extras=True, days=None):
    """Combine recipes into one list. Kit-only items become their home ingredients; amounts are summed by unit;
    package sizes give how much to buy and what is left over; pantry amounts are subtracted when known."""
    k = 'qty_4' if servings == 4 else 'qty_2'
    pan = {p['item']: p for p in pantry()} if skip_pantry else {}
    skips = skip_set()
    skipped = set()
    agg = {}
    cur_rid = [None]
    def add(n, title, unit, q, via=None):
        if n in skips:
            skipped.add(n)
            return
        a = agg.setdefault(n, {'item': n, 'aisle': aisle(n), 'qty': {}, 'recipes': [], 'via': [], 'days': []})
        if title not in a['recipes']:
            a['recipes'].append(title)
            if days and days.get(cur_rid[0]):
                a['days'].append(days[cur_rid[0]])
        if via and via not in a['via']:
            a['via'].append(via)
        if q is not None:
            a['qty'][unit] = a['qty'].get(unit, 0) + q
    for rid in recipe_ids:
        r = R.get(int(rid))
        if not r:
            continue
        cur_rid[0] = int(rid)
        for i in r.get('ingredients', []):
            if i.get('group', 'main') != 'main':
                continue
            n = i['canonical']
            if n in KIT:
                for h in expand(n):
                    if h not in STAPLES:
                        add(h, r['title'], '', None, n)
            elif n not in STAPLES:
                add(n, r['title'], (i.get('unit') or '').strip(), i.get(k))
    buy, have_list = [], []
    for a in agg.values():
        n = a['item']
        a['uses'] = len(a['recipes'])
        a['amount'] = ' + '.join((fmt_qty(q) + (' ' + u if u else '')).strip() for u, q in a['qty'].items())
        a['buy'], a['leftover'], a['leftover_qty'], a['pkg_qty'], a['unit'] = '', '', 0, None, ''
        need_u = list(a['qty'].items())
        p = pan.get(n)
        a['stale_pantry'] = None
        if p is not None and p.get('use_by') and a['days'] and p['use_by'] < min(a['days']):
            a['stale_pantry'] = p['use_by']
            p = None
        if p is not None:
            if p.get('qty') is None or not need_u or len(need_u) > 1 or (p.get('unit') or '') != need_u[0][0] or p['qty'] >= need_u[0][1]:
                have_list.append(n)
                continue
            a['qty'][need_u[0][0]] = need_u[0][1] - p['qty']
            a['amount'] += f" (have {fmt_qty(p['qty'])})"
        if len(a['qty']) == 1:
            u, q = next(iter(a['qty'].items()))
            pk = pkg_for(n, u)
            a['unit'] = u
            if pk and pk.get('size'):
                import math
                packs = max(1, math.ceil(q / pk['size'] - 1e-9))
                left = packs * pk['size'] - q
                a['buy'] = f"{packs} × {pk.get('label') or (fmt_qty(pk['size']) + ' ' + u)}"
                a['pkg_qty'] = packs * pk['size']
                if left > 0.15 * pk['size']:
                    a['leftover_qty'] = round(left, 2)
                    a['leftover'] = (fmt_qty(round(left, 2)) + (' ' + u if u else '')).strip()
        a['shelf_days'] = (PKG.get(n) or {}).get('shelf_days')
        a['windows'] = []
        if a['days'] and a['shelf_days'] and a['shelf_days'] <= 7:
            import datetime
            fut = [d for d in a['days'] if d >= datetime.date.today().isoformat()]
            a['windows'] = buy_windows(fut, a['shelf_days'], datetime.date.today()) if fut else []
        a['buy_later'] = bool(a['windows']) and all(w['later'] for w in a['windows'])
        a['split'] = len(a['windows']) > 1
        del a['qty']
        buy.append(a)
    buy.sort(key=lambda a: (a['aisle'], a['item']))
    ex = []
    if extras:
        with db() as c:
            ex = [dict(x) for x in c.execute('select * from extras order by always desc, item')]
    return {'servings': servings, 'to_buy': buy, 'already_have': sorted(have_list), 'extras': ex, 'skipped': sorted(skipped),
            'shared': sorted(a['item'] for a in buy if a['uses'] > 1),
            'leftovers': sorted([{'item': a['item'], 'amount': a['leftover'], 'shelf_days': a['shelf_days']} for a in buy
                                 if a['leftover'] and (a['shelf_days'] or 30) <= 30], key=lambda x: x['shelf_days'] or 30),
            'stocks_pantry': [a['item'] for a in buy if a['leftover'] and (a['shelf_days'] or 30) > 30]}

def use_ups(lst, exclude_ids=(), n=8):
    """Recipes that use the leftovers this list will create, perishables weighted first."""
    left = {l['item']: l for l in lst.get('leftovers', [])}
    if not left:
        return []
    have = have_set() | {a['item'] for a in lst['to_buy']}
    out = []
    for r in visible():
        if r['id'] in exclude_ids:
            continue
        hit = [x for x in r['needs'] if x in left]
        if not hit:
            continue
        urgency = sum(1.0 / max(1, (left[x].get('shelf_days') or 30)) for x in hit)
        miss = [x for x in r['needs'] if x not in have]
        out.append({'id': r['id'], 'title': r['title'], 'time_min': r.get('time_min'), 'time_max': r.get('time_max'),
                    'uses_leftovers': hit, 'also_buy': miss, 'score': len(hit) + 5 * urgency - 0.3 * len(miss),
                    'hero': f"/img/{r['id']:04d}-hero.jpg" if os.path.exists(f"{IMG}/{r['id']:04d}-hero.jpg") else None})
    return sorted(out, key=lambda x: -x['score'])[:n]

def suggest_plan(count=5, max_minutes=0, must_include=(), exclude=(), use_pantry=True):
    """Greedy: pick meals that reuse what you buy and what you have."""
    have = have_set() if use_pantry else STAPLES
    pool = [r for r in visible() if time_ok(r, max_minutes) and r['id'] not in set(exclude)]
    seeds = [R[i] for i in must_include if i in R] or pool
    best = None
    for seed in seeds[:60]:
        chosen = [R[i] for i in must_include if i in R] or [seed]
        while len(chosen) < count:
            bag = set().union(*[set(c['needs']) for c in chosen])
            cand = None
            for r in pool:
                if r in chosen or r['title'] in [c['title'] for c in chosen]:
                    continue
                need = set(r['needs'])
                reuse = len(need & bag) + 0.6 * len(need & have)
                new = len(need - bag - have)
                sc = reuse - 0.45 * new
                if not cand or sc > cand[0]:
                    cand = (sc, r)
            if not cand:
                break
            chosen.append(cand[1])
        needs = [set(c['needs']) - have for c in chosen]
        bought = set().union(*needs) if needs else set()
        score = sum(len(n) for n in needs) - len(bought)
        tot = (score, -len(bought))
        if not best or tot > best[0]:
            best = (tot, chosen, bought)
    if not best:
        return {'recipes': [], 'shopping_list': shopping_list([])}
    ids = [c['id'] for c in best[1]]
    return {'recipes': [card(c, have) for c in best[1]], 'unique_items_to_buy': len(best[2]),
            'reused_purchases': best[0][0], 'shopping_list': shopping_list(ids)}

def unlocks(recipe_ids=None, max_extra=None):
    if max_extra is None:
        out = _unlocks(recipe_ids, 3)
        return out if len(out) >= 4 else _unlocks(recipe_ids, 5)
    return _unlocks(recipe_ids, max_extra)

def _unlocks(recipe_ids=None, max_extra=3):
    """What else becomes cookable if you buy this plan's shopping list (plus what's in the pantry)."""
    if recipe_ids is None:
        with db() as c:
            recipe_ids = [x[0] for x in c.execute('select recipe_id from plan')]
    ids = {int(i) for i in recipe_ids}
    lst = shopping_list(list(ids))
    bought = {i['item'] for i in lst['to_buy']}
    have = have_set() | bought
    seen, out = {R[i]['title'] for i in ids if i in R}, []
    for r in visible():
        if r['id'] in ids or r['title'] in seen:
            continue
        miss = [n for n in r['needs'] if n not in have]
        uses = [n for n in r['needs'] if n in bought]
        if len(miss) <= max_extra and uses:
            out.append({'id': r['id'], 'title': r['title'], 'time_min': r.get('time_min'), 'time_max': r.get('time_max'),
                        'uses_from_list': uses, 'also_buy': miss,
                        'hero': f"/img/{r['id']:04d}-hero.jpg" if os.path.exists(f"{IMG}/{r['id']:04d}-hero.jpg") else None})
            seen.add(r['title'])
    return sorted(out, key=lambda x: (len(x['also_buy']) - 0.6 * len(x['uses_from_list']), x['time_max'] or 999))

def week_start(d=None):
    import datetime
    d = datetime.date.fromisoformat(d) if isinstance(d, str) else (d or datetime.date.today())
    return d - datetime.timedelta(days=d.weekday())

def get_plan(week=None):
    """week (any date in it, YYYY-MM-DD) limits meals and the shopping list to that Mon-Sun week; unscheduled meals
    count toward the current week. week=None returns everything."""
    import datetime
    with db() as c:
        rows = [dict(x) for x in c.execute('select * from plan order by coalesce(day, "9999"), ord, added')]
        chk = {x['item'] for x in c.execute('select item from checked')}
    rows = [x for x in rows if x['recipe_id'] in R]
    wk = None
    if week:
        ws = week_start(week)
        we = ws + datetime.timedelta(days=6)
        cw = week_start().isoformat()
        rows = [x for x in rows if (x.get('day') and ws.isoformat() <= x['day'] <= we.isoformat())
                or (not x.get('day') and max(x.get('wk') or cw, cw) == ws.isoformat())]
        wk = ws.isoformat()
    s = rows[0]['servings'] if rows else 2
    ids = [x['recipe_id'] for x in rows]
    lst = shopping_list(ids, s, days={x['recipe_id']: x.get('day') for x in rows if x.get('day')})
    for i in lst['to_buy']:
        i['checked'] = (f"{wk}|{i['item']}" if wk else i['item']) in chk or i['item'] in chk
    stats = cook_stats()
    pan_list = pantry()
    meals = []
    for x in rows:
        m = card(R[x['recipe_id']], None, stats)
        m['day'] = x.get('day')
        m['wk'] = week_start(x['day']).isoformat() if x.get('day') else max(x.get('wk') or week_start().isoformat(), week_start().isoformat())
        perish = [PKG[n]['shelf_days'] for n in R[x['recipe_id']]['needs'] if n in PKG and PKG[n].get('shelf_days')]
        m['freshness'] = min(perish) if perish else 30
        m['spoil'] = [{'item': pi['item'], 'use_by': pi['use_by']} for pi in pan_list
                      if pi.get('use_by') and m['day'] and pi['use_by'] < m['day'] and pi['item'] in R[x['recipe_id']]['needs']]
        meals.append(m)
    return {'meals': meals, 'servings': s, 'list': lst, 'week': wk,
            'unlocks': unlocks(ids) if rows else [], 'use_ups': use_ups(lst, set(ids)) if rows else []}

def set_plan(ids, servings=2):
    with LOCK, db() as c:
        old = {r[0]: (r[1], r[2]) for r in c.execute('select recipe_id, day, wk from plan')}
        c.execute('delete from plan')
        if not ids:
            c.execute('delete from checked')
        for o, i in enumerate(ids):
            if int(i) in R:
                d, w = old.get(int(i), (None, None))
                c.execute('insert or replace into plan(recipe_id,servings,ord,added,day,wk) values(?,?,?,?,?,?)',
                          (int(i), servings, o, time.strftime('%F %T'), d, w))
    gcal_soon()
    return get_plan()

def plan_add(rid, on=True, day=None, week=None):
    """week: the Monday of the week an unscheduled meal is planned for (defaults to this week)."""
    wk = week_start(week).isoformat() if week else None
    with LOCK, db() as c:
        if on:
            n = c.execute('select coalesce(max(ord),0)+1 from plan').fetchone()[0]
            s = (c.execute('select servings from plan limit 1').fetchone() or [2])[0]
            c.execute('insert or ignore into plan(recipe_id,servings,ord,added,day,wk) values(?,?,?,?,?,?)', (int(rid), s, n, time.strftime('%F %T'), day, wk))
            if day:
                c.execute('update plan set day=? where recipe_id=?', (day, int(rid)))
            if wk:
                c.execute('update plan set wk=? where recipe_id=?', (wk, int(rid)))
        else:
            c.execute('delete from plan where recipe_id=?', (int(rid),))
    gcal_soon()
    return get_plan()

def plan_day(rid, day, week=None):
    with LOCK, db() as c:
        c.execute('update plan set day=? where recipe_id=?', (day or None, int(rid)))
        if day or week:
            c.execute('update plan set wk=? where recipe_id=?', (week_start(day or week).isoformat(), int(rid)))
    gcal_soon()
    return get_plan()

def arrange_fresh(start):
    """Put meals with the most perishable ingredients (fish, ground meat, herbs) earliest in the week."""
    import datetime
    p = get_plan()
    d0 = datetime.date.fromisoformat(start)
    order = sorted(p['meals'], key=lambda m: (m['freshness'], m['time_max'] or 99))
    with LOCK, db() as c:
        for i, m in enumerate(order):
            c.execute('update plan set day=? where recipe_id=?', ((d0 + datetime.timedelta(days=i)).isoformat(), m['id']))
    gcal_soon()
    return get_plan()

def done_shopping(week=None):
    """Move everything checked (or everything, if nothing is checked) into the pantry with package amounts."""
    p = get_plan(week)
    items = [i for i in p['list']['to_buy'] if i.get('checked')] or p['list']['to_buy']
    with LOCK, db() as c:
        for i in items:
            place = PLACE.get(i['aisle'], 'Pantry')
            soon = 1 if (i.get('shelf_days') or 30) <= 3 else 0
            qty = i.get('pkg_qty')
            c.execute('insert into pantry(item,place,use_soon,added,qty,unit) values(?,?,?,?,?,?) on conflict(item) do update set '
                      'qty=case when excluded.qty is null or pantry.qty is null then excluded.qty else pantry.qty+excluded.qty end, unit=excluded.unit, place=excluded.place',
                      (i['item'], place, soon, time.strftime('%F'), qty, i.get('unit') if qty else None))
        if p.get('week'):
            c.execute('delete from checked where item like ? or item not like ?', (p['week'] + '|%', '%|%'))
        else:
            c.execute('delete from checked')
        c.execute('update extras set checked=0')
        c.execute('delete from extras where always=0 and checked=1')
    return get_plan()

def cooked(rid, rating=0, who='', note='', date='', servings=None, deduct=True):
    """Log a cooked meal, take what it used out of the pantry (amounts when known), drop it from the plan."""
    r = R[int(rid)]
    with LOCK, db() as c:
        s = servings or (c.execute('select servings from plan where recipe_id=?', (int(rid),)).fetchone() or [2])[0]
        c.execute('insert into cooked(recipe_id,date,rating,who,note) values(?,?,?,?,?)', (int(rid), date or time.strftime('%F'), int(rating or 0), who, note))
        if int(rating or 0) > 0:
            c.execute('insert or ignore into fav values(?,?)', (int(rid), time.strftime('%F')))
        c.execute('delete from plan where recipe_id=?', (int(rid),))
        used = []
        if deduct:
            k = 'qty_4' if s == 4 else 'qty_2'
            pan = {x['item']: dict(x) for x in c.execute('select * from pantry')}
            for i in r.get('ingredients', []):
                if i.get('group', 'main') != 'main':
                    continue
                n = i['canonical']
                p = pan.get(n)
                if not p or n in STAPLES:
                    continue
                if p['qty'] is not None and i.get(k) is not None and (p['unit'] or '') == (i.get('unit') or ''):
                    left = p['qty'] - i[k]
                    if left <= 0.05 * max(p['qty'], 1):
                        c.execute('delete from pantry where item=?', (n,))
                        used.append({'item': n, 'left': None})
                    else:
                        c.execute('update pantry set qty=? where item=?', (round(left, 2), n))
                        used.append({'item': n, 'left': (fmt_qty(round(left, 2)) + ' ' + (p['unit'] or '')).strip()})
                elif (PKG.get(n) or {}).get('shelf_days', 30) <= 7 and p['qty'] is None:
                    c.execute('delete from pantry where item=?', (n,))
                    used.append({'item': n, 'left': None})
    return {'ok': True, 'pantry_changes': used, 'stats': cook_stats().get(int(rid))}

def wrap_up(cooked_ids=(), drop_ids=(), move=None):
    """Close out past days: log cooked meals (pantry deducted), drop the ones that didn't happen, or move them."""
    out = {'cooked': [], 'dropped': [], 'moved': []}
    for rid in cooked_ids:
        with db() as c:
            row = c.execute('select day from plan where recipe_id=?', (int(rid),)).fetchone()
        cooked(int(rid), 0, '', '', (row[0] if row and row[0] else ''))
        out['cooked'].append(int(rid))
    with LOCK, db() as c:
        for rid in drop_ids:
            c.execute('delete from plan where recipe_id=?', (int(rid),))
            out['dropped'].append(int(rid))
        for rid, day in (move or {}).items():
            c.execute('update plan set day=? where recipe_id=?', (day or None, int(rid)))
            out['moved'].append(int(rid))
    return out

def ics_feed():
    """iCalendar feed of the scheduled meals (dinner at 6 PM local)."""
    import datetime
    p = get_plan()
    t = setting('dinner_time') or '18:00'
    hh, mm = [int(x) for x in t.split(':')]
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AIpron//Meal plan//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
             'X-WR-CALNAME:AIpron meals', 'X-WR-TIMEZONE:' + TZNAME, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H']
    def esc(x):
        return str(x).replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\n', '\\n')
    stamp = datetime.datetime.utcnow().strftime('%Y%m%dT%H%M%SZ')
    base = os.environ.get('PUBLIC_BASE') or setting('public_url') or ''
    for m in p['meals']:
        if not m.get('day'):
            continue
        d = datetime.date.fromisoformat(m['day'])
        st = datetime.datetime(d.year, d.month, d.day, hh, mm)
        en = st + datetime.timedelta(minutes=max(30, m.get('time_max') or 45))
        r = R[m['id']]
        desc = f"{m['title']}\n{mins_txt(m)}\n\nIngredients:\n" + '\n'.join(
            f"- {fmt_qty(i.get('qty_2'))} {i.get('unit') or ''} {i.get('name')}".replace('  ', ' ') for i in r.get('ingredients', []) if i.get('group', 'main') == 'main') + f"\n\n{base}/#/r/{m['id']}"
        lines += ['BEGIN:VEVENT', f"UID:apron-{m['id']}-{m['day']}@apron", f'DTSTAMP:{stamp}',
                  f"DTSTART:{st.strftime('%Y%m%dT%H%M%S')}", f"DTEND:{en.strftime('%Y%m%dT%H%M%S')}",
                  f"SUMMARY:{esc('Dinner: ' + m['title'])}", f'DESCRIPTION:{esc(desc)}', f"URL:{base}/#/r/{m['id']}", 'END:VEVENT']
    lines.append('END:VCALENDAR')
    out = []
    for l in lines:
        while len(l.encode()) > 74:
            out.append(l[:70]); l = ' ' + l[70:]
        out.append(l)
    return '\r\n'.join(out) + '\r\n'

def mins_txt(m):
    a, b = m.get('time_min'), m.get('time_max')
    return f'{a}-{b} min' if a and b and a != b else (f'{b} min' if b else '')

# ---------- Google Calendar push (service account shared on the target calendar) ----------
GKEY = f'{DATA}/gcal-key.json'
DEFAULT_GCAL = os.environ.get('GCAL_ID', '')
_gtimer = [None]

def gcal_status():
    k = jload(GKEY) or {}
    return {'configured': bool(k.get('client_email')), 'service_email': k.get('client_email'),
            'calendar_id': setting('gcal_id') or DEFAULT_GCAL, 'enabled': (setting('gcal_on') or '1') == '1',
            'last_push': setting('gcal_last_push'), 'last_result': setting('gcal_last_result')}

def _gsession():
    from google.oauth2 import service_account
    from google.auth.transport.requests import AuthorizedSession
    cr = service_account.Credentials.from_service_account_file(GKEY, scopes=['https://www.googleapis.com/auth/calendar.events'])
    return AuthorizedSession(cr)

def gcal_push():
    """Make the Google calendar match the scheduled meals: create, move, or remove AIpron's events. Meals that were
    cooked keep their event as a record."""
    import datetime, urllib.parse
    st = gcal_status()
    if not st['configured'] or not st['enabled']:
        return {'skipped': 'not configured' if not st['configured'] else 'disabled'}
    cal = urllib.parse.quote(st['calendar_id'])
    base = f'https://www.googleapis.com/calendar/v3/calendars/{cal}/events'
    pub = os.environ.get('PUBLIC_BASE') or setting('public_url') or ''
    t = setting('dinner_time') or '18:00'
    hh, mm = [int(x) for x in t.split(':')]
    S_ = _gsession()
    with db() as c:
        plan = {r[0]: r[1] for r in c.execute('select recipe_id, day from plan where day is not null')}
        have = {r[0]: (r[1], r[2]) for r in c.execute('select recipe_id, day, event_id from gcal')}
        cookedset = {(r[0], r[1]) for r in c.execute('select recipe_id, date from cooked')}
    made = moved = removed = 0
    errors = []
    for rid, day in plan.items():
        r = R.get(rid)
        if not r:
            continue
        d = datetime.date.fromisoformat(day)
        stt = datetime.datetime(d.year, d.month, d.day, hh, mm)
        en = stt + datetime.timedelta(minutes=max(30, r.get('time_max') or 45))
        desc = (f"{r.get('subtitle') or ''}\n\nIngredients (2 servings):\n" +
                '\n'.join(f"- {fmt_qty(i.get('qty_2'))} {i.get('unit') or ''} {i.get('name')}".replace('  ', ' ')
                          for i in r.get('ingredients', []) if i.get('group', 'main') == 'main') + f"\n\nRecipe: {pub}/#/r/{rid}")
        body = {'summary': f"Dinner: {r['title']}", 'description': desc,
                'start': {'dateTime': stt.isoformat(), 'timeZone': TZNAME},
                'end': {'dateTime': en.isoformat(), 'timeZone': TZNAME},
                'extendedProperties': {'private': {'apron_id': str(rid)}}, 'source': {'title': 'AIpron', 'url': f'{pub}/#/r/{rid}'}}
        try:
            if rid in have and have[rid][1]:
                if have[rid][0] == day:
                    continue
                res = S_.patch(f'{base}/{have[rid][1]}', json=body, timeout=20)
                if res.status_code == 404 or res.status_code == 410:
                    res = S_.post(base, json=body, timeout=20)
                    made += 1
                else:
                    moved += 1
            else:
                res = S_.post(base, json=body, timeout=20)
                made += 1
            res.raise_for_status()
            ev = res.json()['id']
            with db() as c:
                c.execute('insert into gcal values(?,?,?) on conflict(recipe_id) do update set day=excluded.day, event_id=excluded.event_id', (rid, day, ev))
        except Exception as e:
            errors.append(f"{r['title']}: {getattr(getattr(e, 'response', None), 'text', '')[:160] or e}")
    for rid, (day, ev) in have.items():
        if rid in plan:
            continue
        try:
            if (rid, day) not in cookedset and ev:
                res = S_.delete(f'{base}/{ev}', timeout=20)
                if res.status_code not in (200, 204, 404, 410):
                    res.raise_for_status()
                removed += 1
            with db() as c:
                c.execute('delete from gcal where recipe_id=?', (rid,))
        except Exception as e:
            errors.append(f'remove {rid}: {e}')
    stamp = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    msg = f'{made} added, {moved} moved, {removed} removed' + (f'; {len(errors)} errors: ' + ' | '.join(errors[:3]) if errors else '')
    setting('gcal_last_push', stamp)
    setting('gcal_last_result', msg)
    return {'ok': not errors, 'result': msg}

def gcal_soon(delay=4):
    """Debounced push after plan changes."""
    import threading
    if not os.path.exists(GKEY):
        return
    if _gtimer[0]:
        _gtimer[0].cancel()
    def run():
        try:
            gcal_push()
        except Exception as e:
            setting('gcal_last_result', f'error: {e}')
    _gtimer[0] = threading.Timer(delay, run)
    _gtimer[0].daemon = True
    _gtimer[0].start()

def cal_token():
    t = setting('ics_token')
    if not t:
        import secrets
        t = setting('ics_token', secrets.token_urlsafe(18))
    return t

def history(n=50):
    with db() as c:
        rows = [dict(x) for x in c.execute('select * from cooked order by date desc, id desc limit ?', (n,))]
    for x in rows:
        x['title'] = R[x['recipe_id']]['title'] if x['recipe_id'] in R else '(removed)'
    return rows

def extras_update(add=None, amount='', always=None, remove=None, check=None, on=True):
    with LOCK, db() as c:
        if add:
            c.execute('insert into extras(item,amount,always) values(?,?,?) on conflict(item) do update set amount=excluded.amount',
                      (add.strip().lower(), amount, 1 if always else 0))
        if always is not None and not add and check is None and remove is None:
            pass
        if remove:
            c.execute('delete from extras where item=?', (remove,))
        if check:
            c.execute('update extras set checked=? where item=?', (1 if on else 0, check))
    return get_plan()

def pantry_stamp():
    try:
        return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(os.path.getmtime(f'{DATA}/state.db')))
    except Exception:
        return None

PANTRY_NOTES = []

def pantry_update(add=(), remove=(), place='Pantry', use_soon=None):
    PANTRY_NOTES.clear()
    with LOCK, db() as c:
        for a in add:
            n, note = resolve(a)
            if note:
                PANTRY_NOTES.append(dict(note, typed=a.strip()))
            if n:
                c.execute('insert into pantry(item,place,use_soon,added) values(?,?,?,?) on conflict(item) do update set place=excluded.place',
                          (n, place, 1 if use_soon else 0, time.strftime('%F')))
                if use_soon is not None:
                    c.execute('update pantry set use_soon=? where item=?', (1 if use_soon else 0, n))
        for r in remove:
            c.execute('delete from pantry where item=?', (canon(r),))
    return pantry()

def slug_id():
    return max([k for k in R if k < 90000] + [1000]) + 1

FRAC = {'½': .5, '⅓': .333, '⅔': .667, '¼': .25, '¾': .75, '⅛': .125, '⅕': .2}
UNITS = [(r'tablespoons?|tbsps?\.?|tbs\.?|T\b', 'Tbsp'), (r'teaspoons?|tsps?\.?|t\b', 'tsp'), (r'cups?|c\.', 'cup'),
         (r'ounces?|oz\.?', 'oz'), (r'pounds?|lbs?\.?', 'lb'), (r'cloves?', 'clove'), (r'cans?', 'can'),
         (r'packages?|pkgs?\.?|packets?', 'pkg'), (r'bunch(?:es)?', 'bunch'), (r'heads?', 'head'), (r'grams?|g\b', 'g'),
         (r'kilograms?|kg', 'kg'), (r'milliliters?|ml', 'ml'), (r'liters?|l\b', 'l'), (r'pinch(?:es)?', 'pinch'),
         (r'slices?', 'slice'), (r'stalks?', 'stalk'), (r'sprigs?', 'sprig'), (r'fillets?', 'fillet'), (r'pieces?', 'piece')]

def _num(t):
    t = t.strip()
    for k, v in FRAC.items():
        if k in t:
            w = t.replace(k, '').strip()
            return (float(w) if w else 0) + v
    if ' ' in t:
        w, f = t.split(None, 1)
        return _num(w) + _num(f)
    if '/' in t:
        n, d = t.split('/', 1)
        return float(n) / float(d)
    return float(t)

EXTRA_ALIASES = {'red pepper flakes': 'crushed red pepper flakes', 'chili flakes': 'crushed red pepper flakes', 'chile flakes': 'crushed red pepper flakes'}
FORM_WORDS = {'powder', 'powdered', 'granulated', 'granules', 'salt', 'flakes', 'flake', 'oil', 'paste', 'seed', 'seeds', 'extract',
              'vinegar', 'sauce', 'butter', 'stock', 'broth', 'bouillon', 'dried', 'smoked', 'chips', 'jam', 'syrup', 'concentrate', 'puree', 'purée'}

def norm(name):
    """Lowercase, strip accents and stray punctuation, collapse spaces: 'Crème  Fraîche!' -> 'creme fraiche'."""
    import unicodedata
    n = unicodedata.normalize('NFKD', name or '').encode('ascii', 'ignore').decode().lower()
    n = re.sub(r"[^a-z0-9&' %/.-]+", ' ', n).replace("'", '')
    return re.sub(r'\s+', ' ', n).strip()

def resolve(name):
    """What someone typed (pantry, skip list, extras) -> (name to store, note).
    note is None, {'fixed': known} when a clear typo was corrected, or {'maybe': known} for a close call
    (kept as typed; the app asks "Did you mean...?")."""
    import difflib
    raw = norm(name)
    if not raw:
        return '', None
    n = re.sub(r'^((fresh|large|small|medium|boneless|skinless|organic|whole)\s+)+', '', raw) or raw
    for cand in (raw, n, n[:-1] if n.endswith('s') else None, n[:-2] if n.endswith('es') else None, n + 's'):
        if cand and cand in ALIASES:
            return ALIASES[cand], None
    known = set(ALIASES.values()) | set(PKG)
    if n in known:
        return n, None
    names = list(set(ALIASES) | known)
    def typo_of(k):
        # Each word that differs must look like a misspelling of its counterpart, not a different word.
        a, b = n.split(), k.split()
        return len(a) != len(b) or all(x == y or difflib.SequenceMatcher(None, x, y).ratio() >= 0.6 for x, y in zip(a, b))
    hit = [k for k in difflib.get_close_matches(n, names, n=4, cutoff=0.72) if typo_of(k)][:1]
    if hit:
        k = hit[0]; target = ALIASES.get(k, k)
        r = difflib.SequenceMatcher(None, n, k).ratio()
        # Different form words mean a different product (garlic salt is not garlic powder): only ever suggest.
        same_form = (set(n.split()) & FORM_WORDS) == (set(k.split()) & FORM_WORDS)
        if r >= 0.86 and len(n) >= 5 and same_form:
            return target, {'fixed': target}
        return n, {'maybe': target}
    # Half-typed names: 'five spi' -> 'five spice powder'
    pre = [k for k in names if len(n) >= 4 and k.startswith(n)]
    if len({ALIASES.get(k, k) for k in pre}) == 1:
        return n, {'maybe': ALIASES.get(pre[0], pre[0])}
    return n, None

def match_canonical(name):
    n = re.sub(r'\(.*?\)', '', name.lower()).split(',')[0].replace('-', ' ')
    n = re.sub(r'\b(to taste|as needed|for serving|for garnish|optional|or more)\b', '', n)
    n = re.sub(r'\s+', ' ', n).strip()
    n = re.sub(r'^(fresh|large|small|medium|chopped|minced|diced|sliced|boneless|skinless)\s+', '', n)
    n = EXTRA_ALIASES.get(n, n)
    if n in ALIASES:
        return ALIASES[n]
    known = set(ALIASES.values()) | set(PKG)
    if n in known:
        return n
    if n.endswith('s') and n[:-1] in ALIASES:
        return ALIASES[n[:-1]]
    if n + 's' in known:
        return n + 's'
    best = ''
    for k in known:
        if len(k) > len(best) and re.search(r'\b' + re.escape(k.rstrip('s')) + r's?\b', n):
            best = k
    # A form word makes it a different thing to buy: garlic powder is not garlic, chicken broth is not chicken.
    if best and (set(n.split()) - set(best.split())) & FORM_WORDS:
        return n
    return best or n

def parse_line(line):
    """'1 1/2 cups long-grain rice, rinsed' -> {name, canonical, qty, unit, note}"""
    t = line.strip().lstrip('-*• ').strip()
    if not t:
        return None
    m = re.match(r'^((?:\d+\s+)?\d+(?:[./]\d+)?|\d*\s*[½⅓⅔¼¾⅛⅕])(?:\s*(?:-|–|to)\s*(?:\d+(?:[./]\d+)?|[½⅓⅔¼¾⅛]))?\s*(.*)$', t)
    qty, rest = None, t
    if m:
        try:
            qty = round(_num(m.group(1)), 3)
            rest = m.group(2)
        except Exception:
            qty, rest = None, t
    unit = ''
    for pat, u in UNITS:
        mm = re.match(r'^(' + pat + r')\s+(?:of\s+)?(.*)$', rest, re.I)
        if mm:
            unit, rest = u, mm.group(2)
            break
    name = rest.strip()
    note = None
    if ',' in name:
        name, note = [x.strip() for x in name.split(',', 1)]
    return {'name': name[:1].upper() + name[1:], 'canonical': match_canonical(name), 'qty': qty, 'unit': unit, 'note': note, 'raw': line.strip()}

def recipe_from_text(title, ingredients_text='', steps_text='', servings=2, **kw):
    """Plain-text recipe (one ingredient per line, steps separated by lines) -> AIpron recipe dict."""
    servings = int(servings or 2) or 2
    ings = []
    for line in (ingredients_text or '').splitlines():
        if re.match(r'^\s*[A-Z][A-Za-z ]+:\s*$', line):
            continue
        p = parse_line(line)
        if not p:
            continue
        q = p.pop('qty')
        p['qty_2'] = round(q * 2 / servings, 3) if q is not None else None
        p['qty_4'] = round(q * 4 / servings, 3) if q is not None else None
        p['group'] = 'main'
        ings.append(p)
    chunks = [c.strip() for c in re.split(r'\n\s*\n', steps_text or '') if c.strip()]
    if len(chunks) <= 1:
        chunks = [l.strip() for l in (steps_text or '').splitlines() if l.strip()]
    steps = []
    for n, ch in enumerate(chunks, 1):
        ch = re.sub(r'^(step\s*)?\d+[.):]\s*', '', ch, flags=re.I)
        lines = [l.strip() for l in re.split(r'(?<=[.!?])\s+(?=[A-Z])', ch.replace('\n', ' ')) if l.strip()]
        # A short opening sentence becomes the step's title ("Cook the rice."); otherwise no title, so nothing repeats.
        if len(lines) > 1 and len(lines[0].split()) <= 8:
            steps.append({'n': n, 'title': lines[0].rstrip('.!'), 'lines': lines[1:]})
        else:
            steps.append({'n': n, 'title': '', 'lines': lines})
    r = {'title': title.strip(), 'ingredients': ings, 'steps': steps, 'servings': [2, 4], 'servings_original': servings}
    r.update({k: v for k, v in kw.items() if v not in (None, '', [])})
    return r

def add_recipe(recipe: dict, photo: bytes = None):
    rid = int(recipe.get('id') or slug_id())
    recipe['id'] = rid
    recipe.setdefault('source', 'Added')
    recipe.setdefault('added', time.strftime('%F'))
    recipe.setdefault('servings', [2, 4])
    for i in recipe.get('ingredients', []):
        i.setdefault('group', 'main')
        i['canonical'] = canon(i.get('canonical') or match_canonical(i.get('name') or ''))
        if i.get('qty_4') is None and i.get('qty_2') is not None:
            i['qty_4'] = round(i['qty_2'] * 2, 3)
    for n, st in enumerate(recipe.get('steps', []), 1):
        st.setdefault('n', n)
        if isinstance(st.get('lines'), str):
            st['lines'] = [st['lines']]
    if photo:
        open(f'{IMG}/{rid:04d}-hero.jpg', 'wb').write(photo)
    json.dump(recipe, open(f'{RDIR}/{rid:04d}.json', 'w'), indent=1, ensure_ascii=False)
    load()
    return recipe_full(R[rid])

def add_basic(b):
    """Save a sauce, dressing or spice blend typed on the Add page into basics.json (ids 900+)."""
    parsed = recipe_from_text(b['title'], b.get('ingredients', ''), b.get('steps', ''), 2)
    ings = [{'name': i.get('name') or i.get('raw'), 'canonical': i.get('canonical'), 'qty': i.get('qty_2'), 'unit': i.get('unit') or ''}
            for i in parsed['ingredients']]
    steps = [l for st in parsed['steps'] for l in st.get('lines', [])]
    used = []
    for t in [x.strip() for x in (b.get('used_in') or '').split(',') if x.strip()]:
        hit = next((r for r in R.values() if r.get('kind') != 'basic' and t.lower() in r['title'].lower()), None)
        if hit:
            used.append(hit['id'])
    path = f'{DATA}/basics.json'
    with LOCK:
        cur = jload(path, []) or []
        cur.append({'title': b['title'].strip(), 'kind': b.get('basic_kind') or 'sauce', 'makes': (b.get('makes') or '').strip() or None,
                    'source': 'added', 'ingredients': ings, 'steps': steps, 'note': (b.get('notes') or '').strip() or None, 'used_in': used})
        json.dump(cur, open(path, 'w'), indent=1, ensure_ascii=False)
        rid = basic_id(len(cur))
    load()
    return recipe_full(R[rid])

def delete_recipe(rid):
    r = R.get(int(rid))
    if not r or r.get('source') not in ('Added', 'Paprika'):
        return {'error': 'Only recipes added here can be deleted; scanned cards stay.'}
    os.rename(f'{RDIR}/{int(rid):04d}.json', f'{RDIR}/{int(rid):04d}.json.deleted')
    load()
    return {'ok': True}

def _mins(t):
    if not t:
        return None
    h = re.search(r'(\d+)\s*(?:h|hr|hour)', t, re.I)
    m = re.search(r'(\d+)\s*(?:m|min)', t, re.I)
    v = (int(h.group(1)) * 60 if h else 0) + (int(m.group(1)) if m else 0)
    if not v and re.fullmatch(r'\s*\d+\s*', t):
        v = int(t)
    return v or None

def import_paprika(data: bytes):
    """Paprika export (.paprikarecipes = zip of gzipped JSON, or a single .paprikarecipe)."""
    import zipfile, gzip, io, base64
    blobs = []
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
        blobs = [z.read(n) for n in z.namelist() if not n.endswith('/')]
    except zipfile.BadZipFile:
        blobs = [data]
    added, skipped = [], []
    titles = {r['title'].lower() for r in R.values()}
    for b in blobs:
        try:
            j = json.loads(gzip.decompress(b))
        except Exception:
            try:
                j = json.loads(b)
            except Exception:
                continue
        name = (j.get('name') or '').strip()
        if not name or name.lower() in titles:
            skipped.append(name or '(untitled)')
            continue
        sv = re.search(r'\d+', j.get('servings') or '')
        total = _mins(j.get('total_time')) or ((_mins(j.get('prep_time')) or 0) + (_mins(j.get('cook_time')) or 0)) or None
        r = recipe_from_text(name, j.get('ingredients', ''), j.get('directions', ''), int(sv.group()) if sv else 4,
                             source='Paprika', source_url=j.get('source_url') or j.get('source'), time_min=total, time_max=total,
                             tags=[c.lower() for c in (j.get('categories') or [])][:6],
                             notes=[x for x in [j.get('notes'), j.get('description')] if x])
        photo = None
        if j.get('photo_data'):
            try:
                photo = base64.b64decode(j['photo_data'])
            except Exception:
                photo = None
        add_recipe(r, photo)
        titles.add(name.lower())
        added.append(name)
    return {'added': added, 'skipped_existing': skipped}

def blends():
    out = []
    for r in visible():
        for b in r.get('spice_blends', []) or []:
            out.append(dict(b, recipe_id=r['id'], recipe=r['title']))
    extra = jload(f'{DATA}/blends.json', []) or []
    return extra + out

# ---------- REST ----------
def J(x, code=200):
    return JSONResponse(x, status_code=code, headers={'Cache-Control': 'no-store'})

@mcp.custom_route('/api/stamp', methods=['GET'])
async def a_stamp(req):
    return J({'stamp': pantry_stamp(), 'recipes': len(R)})

def qp(req, k, d=''):
    return req.query_params.get(k, d)

@mcp.custom_route('/api/recipes', methods=['GET'])
async def a_recipes(req):
    return J(search(qp(req, 'q'), int(qp(req, 'max', 0) or 0), qp(req, 'tag'), 500, qp(req, 'mode')))

@mcp.custom_route('/api/recipe/{rid}', methods=['GET'])
async def a_recipe(req):
    rid = int(req.path_params['rid'])
    return J(recipe_full(R[rid], int(qp(req, 'servings', 2) or 2))) if rid in R else J({'error': 'not found'}, 404)

@mcp.custom_route('/api/pantry', methods=['GET', 'POST'])
async def a_pantry(req):
    notes = []
    if req.method == 'POST':
        b = await req.json()
        pantry_update(b.get('add', []), b.get('remove', []), b.get('place', 'Pantry'), b.get('use_soon'))
        notes = list(PANTRY_NOTES)
        if 'skip_add' in b or 'skip_remove' in b:
            skip_update(b.get('skip_add', []), b.get('skip_remove', []))
        if 'set_amount' in b:
            pa = parse_line(b.get('amount') or '') if (b.get('amount') or '').strip() else None
            with LOCK, db() as c:
                c.execute('update pantry set qty=?, unit=? where item=?', (pa['qty'] if pa else None, (pa['unit'] or '') if pa and pa['qty'] is not None else None, b['set_amount']))
    idx = ingredient_index()
    return J({'notes': notes, 'updated': (pantry_stamp()), 'items': [dict(p, uses=len({i for k, ids in idx.items() if k == p['item'] or base_form(k) == base_form(p['item']) for i in ids})) for p in pantry()],
              'ready': can_make(0)[:8], 'close': [c for c in can_make(3) if c['missing']][:10],
              'common': [n for n, v in sorted(idx.items(), key=lambda kv: -len(kv[1]))[:40]], 'skip': sorted(skip_set()),
              'all_ingredients': sorted(set(idx) | set(CAT))})

@mcp.custom_route('/api/ingredients', methods=['GET'])
async def a_ing(req):
    idx = ingredient_index()
    have = have_set()
    return J([{'item': n, 'aisle': aisle(n), 'type': ingredient_type(n), 'recipes': [{'id': i, 'title': R[i]['title']} for i in v], 'have': n in have}
              for n, v in sorted(idx.items(), key=lambda kv: (-len(kv[1]), kv[0]))])

UNDO_TABLES = ('pantry', 'plan', 'checked', 'cooked', 'extras', 'skip', 'fav')
UNDO = {}

def snapshot():
    """Copy the household tables so the next one-tap change can be undone. Keeps the last 20."""
    tok = f'{time.time():.6f}'
    with db() as c:
        UNDO[tok] = {t: [dict(r) for r in c.execute(f'select * from {t}')] for t in UNDO_TABLES}
    for k in sorted(UNDO)[:-20]:
        UNDO.pop(k, None)
    return tok

def undo(tok):
    snap = UNDO.pop(tok, None)
    if not snap:
        return {'ok': False, 'error': 'That change can no longer be undone.'}
    with LOCK, db() as c:
        for t, rows in snap.items():
            c.execute(f'delete from {t}')
            for row in rows:
                c.execute(f"insert into {t}({','.join(row)}) values({','.join('?' * len(row))})", list(row.values()))
    gcal_soon()
    return {'ok': True}

@mcp.custom_route('/api/snap', methods=['POST'])
async def a_snap(req):
    return J({'token': snapshot()})

@mcp.custom_route('/api/undo', methods=['POST'])
async def a_undo(req):
    b = await req.json()
    return J(undo(b.get('token', '')))

@mcp.custom_route('/api/plan', methods=['GET', 'POST'])
async def a_plan(req):
    if req.method == 'POST':
        b = await req.json()
        if any(k in b for k in ('toggle', 'day_for', 'arrange', 'ids')):
            gcal_soon()
        if 'toggle' in b:
            return J(plan_add(b['toggle'], b.get('on', True), b.get('day'), b.get('week')))
        if 'day_for' in b:
            return J(plan_day(b['day_for'], b.get('day'), b.get('week')))
        if 'arrange' in b:
            return J(arrange_fresh(b['arrange']))
        if b.get('shopped'):
            done_shopping(b.get('week'))
            return J(get_plan(b.get('week')))
        if 'extra' in b:
            return J(extras_update(add=b['extra'], amount=b.get('amount', ''), always=b.get('always')))
        if 'extra_remove' in b:
            return J(extras_update(remove=b['extra_remove']))
        if 'extra_check' in b:
            return J(extras_update(check=b['extra_check'], on=b.get('on', True)))
        if 'check' in b:
            with LOCK, db() as c:
                if b.get('on', True):
                    c.execute('insert or ignore into checked values(?)', (b['check'],))
                else:
                    c.execute('delete from checked where item=?', (b['check'],))
            return J(get_plan())
        r = set_plan(b.get('ids', []), int(b.get('servings', 2)))
        if b.get('week') and b.get('new_ids'):
            for i in b['new_ids']:
                plan_day(i, None, b['week'])
            r = get_plan()
        return J(r)
    return J(get_plan(qp(req, 'week') or None))

@mcp.custom_route('/api/cooked', methods=['GET', 'POST'])
async def a_cooked(req):
    if req.method == 'POST':
        b = await req.json()
        gcal_soon()
        return J(cooked(b['recipe_id'], b.get('rating', 0), b.get('who', ''), b.get('note', ''), b.get('date', ''), b.get('servings'), b.get('deduct', True)))
    return J(history())

@mcp.custom_route('/api/calendar', methods=['GET', 'POST'])
async def a_calendar(req):
    if req.method == 'POST':
        b = await req.json()
        if 'wrap' in b:
            wrap_up(b['wrap'].get('cooked', []), b['wrap'].get('drop', []), b['wrap'].get('move'))
            gcal_soon()
        if 'gcal_id' in b and '@' in (b['gcal_id'] or ''):
            setting('gcal_id', b['gcal_id'].strip())
            with db() as c:
                c.execute('delete from gcal')
        if 'gcal_on' in b:
            setting('gcal_on', '1' if b['gcal_on'] else '0')
        if b.get('gcal_push'):
            import anyio
            await anyio.to_thread.run_sync(gcal_push)
        if 'dinner_time' in b and re.fullmatch(r'\d{1,2}:\d{2}', b['dinner_time'] or ''):
            setting('dinner_time', b['dinner_time'])
            with db() as c:
                c.execute('update gcal set day=null')
            gcal_soon()
        if b.get('reset_token'):
            setting('ics_token', '')
    tok = cal_token()
    return J({'plan': get_plan(), 'gcal': gcal_status(), 'ics_path': f'/cal/{tok}.ics', 'last_sync': setting('ics_last_fetch'),
              'last_client': setting('ics_last_client'), 'dinner_time': setting('dinner_time') or '18:00'})

@mcp.custom_route('/cal/{tok}.ics', methods=['GET'])
async def a_ics(req):
    if req.path_params['tok'] != cal_token():
        return Response(status_code=404)
    setting('ics_last_fetch', time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()))
    setting('ics_last_client', (req.headers.get('user-agent') or '')[:80])
    return Response(ics_feed(), media_type='text/calendar; charset=utf-8', headers={'Cache-Control': 'no-store'})

@mcp.custom_route('/api/fav', methods=['POST'])
async def a_fav(req):
    b = await req.json()
    return J(set_fav(b['id'], b.get('on', True)))

@mcp.custom_route('/api/add', methods=['POST'])
async def a_add(req):
    b = await req.json()
    if b.get('preview'):
        return J(recipe_from_text(b.get('title', ''), b.get('ingredients', ''), b.get('steps', ''), b.get('servings', 2)))
    if not (b.get('title') or '').strip():
        return J({'error': 'A title is required'}, 400)
    if b.get('kind') == 'basic':
        return J(add_basic(b))
    r = recipe_from_text(b['title'], b.get('ingredients', ''), b.get('steps', ''), b.get('servings', 2),
                         subtitle=b.get('subtitle'), time_min=b.get('time_min') or b.get('time_max'), time_max=b.get('time_max') or b.get('time_min'),
                         tags=[t.strip().lower() for t in (b.get('tags') or '').split(',') if t.strip()], notes=[b['notes']] if b.get('notes') else [],
                         source_url=b.get('source_url'))
    import base64
    photo = base64.b64decode(b['photo'].split(',', 1)[-1]) if b.get('photo') else None
    return J(add_recipe(r, photo))

@mcp.custom_route('/api/import/paprika', methods=['POST'])
async def a_paprika(req):
    import anyio
    data = await req.body()
    return J(await anyio.to_thread.run_sync(import_paprika, data))

@mcp.custom_route('/api/recipe/{rid}/delete', methods=['POST'])
async def a_del(req):
    return J(delete_recipe(int(req.path_params['rid'])))

@mcp.custom_route('/api/suggest', methods=['GET'])
async def a_suggest(req):
    with db() as c:
        cur = [x[0] for x in c.execute('select recipe_id from plan')]
    keep = cur if qp(req, 'keep') == '1' else []
    return J(suggest_plan(int(qp(req, 'count', 5) or 5), int(qp(req, 'max', 0) or 0), keep))

@mcp.custom_route('/api/blends', methods=['GET'])
async def a_blends(req):
    return J(blends())

@mcp.custom_route('/api/health', methods=['GET'])
async def a_health(req):
    return J({'ok': True, 'recipes': len(visible())})

@mcp.custom_route('/cards/{rid}', methods=['GET'])
async def a_card(req):
    r = R.get(int(req.path_params['rid']))
    p = r and r.get('card_file') and os.path.join(CARDS, r['card_file'])
    return FileResponse(p, media_type='application/pdf') if p and os.path.exists(p) else Response(status_code=404)

@mcp.custom_route('/img/{path:path}', methods=['GET'])
async def a_img(req):
    p = os.path.normpath(os.path.join(IMG, req.path_params['path']))
    if not p.startswith(IMG) or not os.path.exists(p):
        return Response(status_code=404)
    return FileResponse(p, headers={'Cache-Control': 'max-age=86400'})

# ---------- Ask (any OpenAI-compatible or Anthropic model server; configured in Settings or env) ----------
import urllib.request
# Optional defaults for Ask; Settings in the app override these. LLM_* preferred, OMLX_* still read.
OMLX = (os.environ.get('LLM_URL') or os.environ.get('OMLX_URL', '')).rstrip('/')
OMLX_KEY = os.environ.get('LLM_API_KEY') or os.environ.get('OMLX_API_KEY', '')
OMLX_MODEL = os.environ.get('LLM_MODEL') or os.environ.get('OMLX_MODEL', '')

def llm_cfg():
    """Ask settings: saved settings win, environment variables are the fallback."""
    return {'provider': setting('llm_provider') or 'openai',
            'url': (setting('llm_url') or OMLX).rstrip('/'),
            'key': setting('llm_key') or OMLX_KEY,
            'model': setting('llm_model') or OMLX_MODEL,
            'no_think': (setting('llm_no_think') or '1') == '1'}

def _http(url, body=None, headers=None, timeout=240):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 method='POST' if body is not None else 'GET', headers=dict({'Content-Type': 'application/json'}, **(headers or {})))
    return json.load(urllib.request.urlopen(req, timeout=timeout))

def _auth(cfg):
    if cfg['provider'] == 'anthropic':
        return {'x-api-key': cfg['key'], 'anthropic-version': '2023-06-01'} if cfg['key'] else {'anthropic-version': '2023-06-01'}
    return {'Authorization': 'Bearer ' + cfg['key']} if cfg['key'] else {}

def list_models(cfg=None):
    cfg = cfg or llm_cfg()
    d = _http(cfg['url'] + '/models', headers=_auth(cfg), timeout=10)
    return [m.get('id') for m in d.get('data', []) if m.get('id')]

def _model():
    cfg = llm_cfg()
    if cfg['model']:
        return cfg['model']
    ms = list_models(cfg)
    return ms[0] if ms else ''

def _slim(x, n=12):
    if isinstance(x, list):
        return [_slim(i, n) for i in x[:n]]
    if isinstance(x, dict):
        return {k: _slim(v, n) for k, v in x.items() if k not in ('hero', 'pct', 'img', 'card_pages', 'raw', 'uncertain', 'photo_bbox', 'hero_photo', 'page')}
    return x

def find_in_recipes(term):
    """Find a dish, sauce, blend or technique inside the collection (titles, ingredients, steps, notes, kit items,
    blends, basics). Returns matching recipes' ingredients and steps so sauces can be explained."""
    t = (term or '').lower().strip()
    words = [w for w in re.findall(r'[a-z]+', t) if len(w) > 2 and w not in ('how', 'make', 'the', 'recipe', 'sauce', 'for', 'seasoning', 'blend', 'spice', 'mix', 'homemade')] or [t]
    out = {'kit_or_blend': [], 'recipes': []}
    for k, v in KIT.items():
        if t in k or all(w in k for w in words):
            out['kit_or_blend'].append({'item': k, 'home_ingredients': v['home'], 'how': v.get('how')})
    hits = []
    for r in R.values():
        if r.get('duplicate_of'):
            continue
        hay = ' '.join([r['title'], r.get('subtitle') or '', ' '.join(i.get('name', '') for i in r.get('ingredients', [])),
                        ' '.join(' '.join(st.get('lines', [])) for st in r.get('steps', [])), ' '.join(r.get('notes') or [])]).lower()
        if all(w in hay for w in words):
            sc = sum(hay.count(w) for w in words) + (5 if t in hay else 0) + (20 if t in r['title'].lower() else 0)
            hits.append((sc, r))
    for sc, r in sorted(hits, key=lambda x: -x[0])[:3]:
        out['recipes'].append({'id': r['id'], 'title': r['title'], 'subtitle': r.get('subtitle'), 'basic': r.get('kind') == 'basic',
                               'ingredients': [f"{fmt_qty(i.get('qty_2'))} {i.get('unit') or ''} {i.get('name')}".strip() for i in r.get('ingredients', []) if i.get('group', 'main') == 'main'],
                               'steps': [{'n': st['n'], 'title': st.get('title'), 'lines': st.get('lines')} for st in r.get('steps', [])]})
    out['found'] = bool(out['kit_or_blend'] or out['recipes'])
    return out

UA = {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'}

def web_search(query, preferred_first=True, n=6):
    """Web search via Bing RSS. Results from the household's preferred recipe source (Settings) are listed first."""
    import urllib.parse, html as H
    def bing(q):
        try:
            x = urllib.request.urlopen(urllib.request.Request('https://www.bing.com/search?format=rss&q=' + urllib.parse.quote(q), headers=UA), timeout=12).read().decode('utf-8', 'ignore')
        except Exception:
            return []
        return [{'title': H.unescape(t), 'url': H.unescape(l), 'snippet': H.unescape(re.sub('<[^>]+>', '', d))[:300]}
                for t, l, d in re.findall(r'<item><title>(.*?)</title><link>(.*?)</link><description>(.*?)</description>', x, re.S)]
    words = [w for w in re.findall(r'[a-z]+', query.lower()) if len(w) > 2 and w not in ('recipe', 'how', 'make')]
    def relevant(r):
        tt = (r['title'] + ' ' + r['snippet'] + ' ' + r['url']).lower()
        return sum(w in tt for w in words) >= max(1, len(words) - 1)
    res, seen = [], set()
    src = (setting('source') or '').strip()
    qs = ([f'{src} {query}'] if src and preferred_first else []) + [f'{query} recipe']
    for q in qs:
        for r in bing(q):
            if r['url'] in seen or not relevant(r):
                continue
            seen.add(r['url'])
            key = re.sub(r'[^a-z0-9]', '', src.lower())
            r['preferred'] = bool(key) and key in re.sub(r'[^a-z0-9]', '', r['url'].lower())
            res.append(r)
    res.sort(key=lambda r: not r['preferred'])
    return res[:n]

def fetch_page(url, max_chars=9000):
    """Fetch a web page or PDF and return its readable text (prefers schema.org Recipe data when the page has it)."""
    import html as H, io
    u = re.sub(r'^https?://media\.blueapron\.com/', 'https://s3.amazonaws.com/media.blueapron.com/', url)
    try:
        raw = urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=20).read()
    except Exception as e:
        return {'url': url, 'error': str(e)}
    if raw[:4] == b'%PDF':
        try:
            from pypdf import PdfReader
            txt = '\n'.join((pg.extract_text() or '') for pg in PdfReader(io.BytesIO(raw)).pages)
        except Exception as e:
            return {'url': url, 'error': 'PDF unreadable: ' + str(e)}
    else:
        h = raw.decode('utf-8', 'ignore')
        rec = next((b for b in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', h, re.S) if 'Recipe' in b), None)
        if rec:
            txt = 'RECIPE DATA: ' + re.sub(r'\s+', ' ', rec)
        else:
            h = re.sub(r'(?is)<(script|style|nav|header|footer|aside)[^>]*>.*?</\1>', ' ', h)
            txt = H.unescape(re.sub(r'<[^>]+>', ' ', h))
    txt = re.sub(r'[ \t]+', ' ', re.sub(r'\n\s*\n+', '\n', txt)).strip()
    return {'url': url, 'text': txt[:max_chars], 'truncated': len(txt) > max_chars}

def _save_from_ask(a):
    r = add_recipe(recipe_from_text(a.get('title', ''), a.get('ingredients', ''), a.get('steps', ''), int(a.get('servings') or 4),
                                    source='Added', source_url=a.get('source_url') or None))
    return {'saved': r['id'], 'title': r['title'], 'link': f"#/r/{r['id']}"}

ASK_TOOLS = {
    'find_in_recipes': (lambda a: find_in_recipes(a.get('term', '')),
        'Look up a dish, sauce, spice blend or technique INSIDE the household collection (titles, ingredients, steps, notes, kit items, basics). Use this first for any "how do I make X" question.',
        {'term': 'string'}),
    'web_search': (lambda a: web_search(a.get('query', '')),
        'Search the web for a recipe. Results from the household preferred recipe source are listed first. ONLY call this after the user has agreed to a web search.',
        {'query': 'string'}),
    'fetch_page': (lambda a: fetch_page(a.get('url', '')),
        'Read a web page or PDF found by web_search to get the actual recipe.', {'url': 'string'}),
    'save_recipe': (_save_from_ask,
        'Save a recipe into the household collection. ONLY when the user asks to save it. ingredients: one per line with amounts; steps: one paragraph per step.',
        {'title': 'string', 'ingredients': 'string', 'steps': 'string', 'servings': 'integer', 'source_url': 'string'}),
    'search_recipes': (lambda a: search(a.get('query', ''), int(a.get('max_minutes') or 0), '', 15),
        'Search recipes by words in title/ingredients/tags. max_minutes filters cooking time.',
        {'query': 'string', 'max_minutes': 'integer'}),
    'get_recipe': (lambda a: recipe_full(R[int(a['recipe_id'])], int(a.get('servings') or 2)) if int(a.get('recipe_id', 0)) in R else {'error': 'not found'},
        'Full recipe with ingredients, quantities and steps.', {'recipe_id': 'integer', 'servings': 'integer'}),
    'what_can_we_make': (lambda a: can_make(int(a.get('max_missing') or 0), int(a.get('max_minutes') or 0))[:15],
        'Recipes makeable from the pantry, or missing at most max_missing items (use 3 for "closest"/"almost there"). Sorted fewest missing first: the first result is the closest. "swaps" lists pantry items standing in for an ingredient.', {'max_missing': 'integer', 'max_minutes': 'integer'}),
    'recipes_using': (lambda a: recipes_using(a.get('ingredients') or [], int(a.get('max_minutes') or 0))[:15],
        'Recipes that use any of these ingredients.', {'ingredients': 'array', 'max_minutes': 'integer'}),
    'what_else_could_we_make': (lambda a: unlocks(a.get('recipe_ids') or None, (int(a['max_extra']) if a.get('max_extra') else None)),
        'Other recipes that become cookable if we buy the shopping list for these recipes (default current meal plan).',
        {'recipe_ids': 'array', 'max_extra': 'integer'}),
    'plan_meals': (lambda a: suggest_plan(int(a.get('count') or 5), int(a.get('max_minutes') or 0), [int(i) for i in a.get('must_include') or []]),
        'Suggest meals that share ingredients, with a combined shopping list. Does not save.',
        {'count': 'integer', 'max_minutes': 'integer', 'must_include': 'array'}),
    'add_to_meal_plan': (lambda a: plan_add(int(a['recipe_id']), True)['meals'],
        "Add a recipe to the household's meal plan.", {'recipe_id': 'integer'}),
    'update_pantry': (lambda a: pantry_update(a.get('add') or [], a.get('remove') or [], a.get('place') or 'Pantry'),
        'Add or remove pantry items. place: Fridge, Freezer or Pantry.', {'add': 'array', 'remove': 'array', 'place': 'string'}),
}

def _tool_schema():
    out = []
    for name, (_, desc, params) in ASK_TOOLS.items():
        props = {k: ({'type': 'array', 'items': {'type': 'integer' if 'id' in k else 'string'}} if t == 'array' else {'type': t}) for k, t in params.items()}
        out.append({'type': 'function', 'function': {'name': name, 'description': desc, 'parameters': {'type': 'object', 'properties': props}}})
    return out

def ask_context():
    p = get_plan()
    cat = '\n'.join('%s|%s|%smin|%s' % (r['id'], r['title'], r.get('time_max') or '?', ', '.join(r['needs'])) for r in visible())
    meals = ', '.join('%s (id %s)' % (m['title'], m['id']) for m in p['meals']) or 'none'
    unl = ', '.join('%s (id %s%s)' % (u['title'], u['id'], (', also buy ' + '/'.join(u['also_buy'])) if u['also_buy'] else '') for u in p['unlocks'][:12]) or 'n/a'
    return ('PANTRY: %s (salt, pepper, olive oil always assumed)\nMEAL PLAN: %s\nSHOPPING LIST: %s\n'
            'ALSO COOKABLE WITH THAT LIST: %s\nCATALOG (id|title|max minutes|ingredients to buy):\n%s') % (
        ', '.join(x['item'] for x in pantry()) or 'empty', meals,
        ', '.join(i['item'] for i in p['list']['to_buy']) or 'empty', unl, cat)

SYS = ("You are AIpron, the kitchen assistant for a household. Answer from their recipe collection, pantry and "
       "meal plan below; use tools for details or to make changes they ask for. Be brief and practical: short sentences or "
       "bullets, no preamble. Always refer to recipes as markdown links like [Pork Udon](#/r/13). US English.\n"
       "Rules:\n"
       "1. For any 'how do I make X' or 'what's in X' question, call find_in_recipes first, then answer directly with the "
       "ingredients and method from the card (scale to the servings asked). Never offer to look something up; just look it up.\n"
       "2. If find_in_recipes finds nothing, say plainly: \"We don't have a recipe for that in AIpron. Want me to search the web?\" "
       "Do not search until the user says yes.\n"
       "3. When the user agrees, call web_search, prefer a result from the household's preferred source if there is one, read it with fetch_page, and give the recipe with "
       "its source link. Then offer to save it to AIpron (save_recipe) and only save if they say so.\n"
       "4. Never invent quantities. If a source lacks them, say so.\n\n")

def _run_tool(fn, args):
    try:
        out = ASK_TOOLS[fn][0](args) if fn in ASK_TOOLS else {'error': 'unknown tool'}
    except Exception as e:
        out = {'error': str(e)}
    return json.dumps(_slim(out))[:12000]

ASK_BUDGET = int(os.environ.get('ASK_TIMEOUT', '150'))  # seconds for a whole answer, tool steps included

def _ask_err(e):
    if isinstance(e, (TimeoutError, socket.timeout)) or 'timed out' in str(e).lower():
        return ("The model server is reachable but didn't answer in time. It may be busy with another request or stuck; "
                "restarting it usually fixes this. A smaller or faster model also helps.")
    return f'Could not reach the model: {getattr(e, "read", lambda: b"")().decode()[:200] or e}'

def ask_probe():
    """Ask the model for a couple of words, to tell 'listening' apart from 'actually answering'."""
    cfg = llm_cfg(); t = time.time()
    try:
        model = _model()
        if cfg['provider'] == 'anthropic':
            _http(cfg['url'] + '/messages', {'model': model, 'max_tokens': 5, 'messages': [{'role': 'user', 'content': 'Say OK.'}]}, _auth(cfg), timeout=25)
        else:
            body = {'model': model, 'messages': [{'role': 'user', 'content': 'Say OK.'}], 'max_tokens': 5}
            if cfg['no_think']:
                body['chat_template_kwargs'] = {'enable_thinking': False}
            _http(cfg['url'] + '/chat/completions', body, _auth(cfg), timeout=25)
        return {'ok': True, 'model': model, 'seconds': round(time.time() - t, 1)}
    except Exception as e:
        return {'ok': False, 'error': _ask_err(e)}

def ask(messages):
    cfg = llm_cfg()
    if not cfg['url']:
        return {'error': 'No model server is set up. Add one in Settings.'}
    try:
        model = _model()
    except Exception as e:
        return {'error': f'Could not reach the model server ({cfg["url"]}): {e}'}
    system = SYS + ask_context()
    convo = [m for m in messages if m.get('role') in ('user', 'assistant')][-12:]
    used = []
    t0 = time.time()
    left = lambda: max(15, ASK_BUDGET - (time.time() - t0))
    if cfg['provider'] == 'anthropic':
        tools = [{'name': t['function']['name'], 'description': t['function']['description'], 'input_schema': t['function']['parameters']} for t in _tool_schema()]
        msgs = [{'role': m['role'], 'content': m['content']} for m in convo]
        for _ in range(6):
            try:
                res = _http(cfg['url'] + '/messages', {'model': model, 'system': system, 'messages': msgs, 'tools': tools, 'max_tokens': 1500}, _auth(cfg), timeout=left())
            except Exception as e:
                return {'error': _ask_err(e)}
            blocks = res.get('content', [])
            calls = [b2 for b2 in blocks if b2.get('type') == 'tool_use']
            if not calls:
                return {'answer': '\n'.join(b2.get('text', '') for b2 in blocks if b2.get('type') == 'text').strip(), 'model': model, 'tools_used': used}
            msgs.append({'role': 'assistant', 'content': blocks})
            results = []
            for c in calls:
                used.append(c['name'])
                results.append({'type': 'tool_result', 'tool_use_id': c['id'], 'content': _run_tool(c['name'], c.get('input') or {})})
            msgs.append({'role': 'user', 'content': results})
        return {'answer': 'I ran out of steps working that out. Try a narrower question.', 'model': model, 'tools_used': used}
    msgs = [{'role': 'system', 'content': system}] + convo
    for _ in range(6):
        body = {'model': model, 'messages': msgs, 'tools': _tool_schema(), 'temperature': 0.3, 'max_tokens': 1500}
        if cfg['no_think']:
            body['chat_template_kwargs'] = {'enable_thinking': False}
        try:
            res = _http(cfg['url'] + '/chat/completions', body, _auth(cfg), timeout=left())
        except Exception as e:
            return {'error': _ask_err(e)}
        m = res['choices'][0]['message']
        calls = m.get('tool_calls') or []
        if not calls:
            txt = re.sub(r'<think>.*?</think>', '', m.get('content') or '', flags=re.S).strip() or (m.get('reasoning_content') or '').strip()
            return {'answer': txt, 'model': model, 'tools_used': used}
        msgs.append({'role': 'assistant', 'content': m.get('content') or '', 'tool_calls': calls})
        for c in calls:
            fn = c['function']['name']
            try:
                args = json.loads(c['function'].get('arguments') or '{}')
            except Exception:
                args = {}
            used.append(fn)
            msgs.append({'role': 'tool', 'tool_call_id': c.get('id', fn), 'content': _run_tool(fn, args)})
    return {'answer': 'I ran out of steps working that out. Try a narrower question.', 'model': model, 'tools_used': used}

SETTING_KEYS = ('units', 'people', 'source', 'llm_provider', 'llm_url', 'llm_model', 'llm_no_think', 'dinner_time', 'gcal_id', 'gcal_on')

def settings_view():
    cfg = llm_cfg()
    k = cfg['key']
    return {'units': setting('units') or 'us', 'people': setting('people') or '', 'source': setting('source') or '',
            'llm': {'provider': cfg['provider'], 'url': cfg['url'], 'model': cfg['model'], 'no_think': cfg['no_think'],
                    'key_set': bool(k), 'key_hint': ('...' + k[-2:]) if k and len(k) > 4 else ('set' if k else '')},
            'dinner_time': setting('dinner_time') or '18:00', 'ics_path': f'/cal/{cal_token()}.ics',
            'ics_last': setting('ics_last_fetch'), 'gcal': gcal_status()}

@mcp.custom_route('/api/settings', methods=['GET', 'POST'])
async def a_settings(req):
    host = req.headers.get('x-forwarded-host') or req.headers.get('host')
    if host and not host.startswith(('127.', 'localhost')):
        proto = req.headers.get('x-forwarded-proto') or req.url.scheme
        if setting('public_url') != f'{proto}://{host}':
            setting('public_url', f'{proto}://{host}')
    if req.method == 'POST':
        b = await req.json()
        for k in SETTING_KEYS:
            if k in b and b[k] is not None:
                v = b[k]
                if isinstance(v, bool):
                    v = '1' if v else '0'
                setting(k, str(v).strip())
        if 'llm_key' in b:
            setting('llm_key', (b['llm_key'] or '').strip())
        if b.get('reset_ics'):
            setting('ics_token', '')
        if 'dinner_time' in b:
            with db() as c:
                c.execute('update gcal set day=null')
            gcal_soon()
    return J(settings_view())

@mcp.custom_route('/api/settings/test', methods=['POST'])
async def a_settings_test(req):
    import anyio
    b = await req.json()
    cfg = llm_cfg()
    cfg.update({k2: v for k2, v in {'provider': b.get('provider'), 'url': (b.get('url') or '').rstrip('/'), 'key': b.get('key')}.items() if v})
    def run():
        try:
            if cfg['provider'] == 'anthropic':
                ms = [m.get('id') for m in _http(cfg['url'] + '/models', headers=_auth(cfg), timeout=10).get('data', [])]
            else:
                ms = list_models(cfg)
            return {'ok': True, 'models': ms}
        except Exception as e:
            msg = getattr(e, 'read', lambda: b'')().decode()[:200] if hasattr(e, 'read') else ''
            return {'ok': False, 'error': msg or str(e)}
    return J(await anyio.to_thread.run_sync(run))

# ---------- Backup & restore ----------
STATE_TABLES = ('pantry', 'plan', 'checked', 'cooked', 'extras', 'skip', 'fav', 'settings', 'gcal')
SECRET_SETTINGS = ('llm_key',)

def make_backup(photos=False):
    import zipfile, io
    buf = io.BytesIO()
    with db() as c:
        st = {t: [dict(r) for r in c.execute(f'select * from {t}')] for t in STATE_TABLES}
    st['settings'] = [r for r in st['settings'] if r['key'] not in SECRET_SETTINGS]
    files = sorted(glob.glob(f'{RDIR}/*.json')) + [f for f in glob.glob(f'{DATA}/*.json') if not f.endswith('gcal-key.json')]
    imgs = sorted(glob.glob(f'{IMG}/**/*.*', recursive=True)) if photos else []
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('manifest.json', json.dumps({'app': 'apron', 'format': 1, 'created': time.strftime('%Y-%m-%dT%H:%M:%S'),
                                                'recipes': len(glob.glob(f'{RDIR}/*.json')), 'photos': len(imgs),
                                                'counts': {t: len(v) for t, v in st.items()}}, indent=1))
        z.writestr('state.json', json.dumps(st, indent=1))
        for f in files:
            z.write(f, os.path.relpath(f, DATA))
        for f in imgs:
            z.write(f, os.path.relpath(f, DATA), compress_type=zipfile.ZIP_STORED)
    return buf.getvalue()

def inspect_backup(data):
    import zipfile, io
    z = zipfile.ZipFile(io.BytesIO(data))
    m = json.loads(z.read('manifest.json'))
    if m.get('app') != 'apron':
        raise ValueError('This file is not an AIpron backup.')
    return z, m

def restore_backup(data, recipes=True):
    import zipfile
    z, m = inspect_backup(data)
    os.makedirs(f'{DATA}/backups', exist_ok=True)
    safety = f"{DATA}/backups/before-restore-{time.strftime('%Y%m%d-%H%M%S')}.zip"
    open(safety, 'wb').write(make_backup(False))
    st = json.loads(z.read('state.json'))
    with LOCK, db() as c:
        for t in STATE_TABLES:
            if t not in st:
                continue
            keep = {}
            if t == 'settings':
                keep = {r[0]: r[1] for r in c.execute('select key, value from settings') if r[0] in SECRET_SETTINGS}
            c.execute(f'delete from {t}')
            cols = {r[1] for r in c.execute(f'pragma table_info({t})')}
            for row in st[t]:
                row = {k: v for k, v in row.items() if k in cols}
                if row:
                    c.execute(f"insert or replace into {t}({','.join(row)}) values({','.join('?' * len(row))})", list(row.values()))
            for k, v in keep.items():
                c.execute('insert or replace into settings values(?,?)', (k, v))
    n_rec = n_img = 0
    if recipes:
        for name in z.namelist():
            if name.startswith('recipes/') and name.endswith('.json'):
                open(f'{DATA}/{name}', 'wb').write(z.read(name)); n_rec += 1
            elif name.startswith('img/') and not name.endswith('/'):
                os.makedirs(os.path.dirname(f'{DATA}/{name}'), exist_ok=True)
                open(f'{DATA}/{name}', 'wb').write(z.read(name)); n_img += 1
            elif '/' not in name and name.endswith('.json') and name not in ('manifest.json', 'state.json'):
                open(f'{DATA}/{name}', 'wb').write(z.read(name))
        load()
    return {'ok': True, 'restored': m.get('counts'), 'recipes': n_rec, 'photos': n_img, 'safety_copy': os.path.basename(safety)}

@mcp.custom_route('/api/backup', methods=['GET'])
async def a_backup(req):
    import anyio
    photos = qp(req, 'photos') == '1'
    data = await anyio.to_thread.run_sync(make_backup, photos)
    name = f"apron-{'full' if photos else 'household'}-backup-{time.strftime('%Y-%m-%d')}.zip"
    return Response(data, media_type='application/zip', headers={'Content-Disposition': f'attachment; filename="{name}"', 'Cache-Control': 'no-store'})

@mcp.custom_route('/api/backup/info', methods=['GET'])
async def a_backup_info(req):
    size = sum(os.path.getsize(f) for f in glob.glob(f'{IMG}/**/*.*', recursive=True))
    safety = sorted(os.path.basename(f) for f in glob.glob(f'{DATA}/backups/*.zip'))[-5:]
    return J({'photos_mb': round(size / 1048576), 'recipes': len(glob.glob(f'{RDIR}/*.json')), 'safety_copies': safety})

@mcp.custom_route('/api/restore', methods=['POST'])
async def a_restore(req):
    import anyio
    data = await req.body()
    try:
        if qp(req, 'check') == '1':
            z, m = inspect_backup(data)
            return J({'ok': True, 'manifest': m})
        res = await anyio.to_thread.run_sync(lambda: restore_backup(data, qp(req, 'recipes', '1') == '1'))
        gcal_soon()
        return J(res)
    except Exception as e:
        return J({'ok': False, 'error': str(e)}, 400)

@mcp.custom_route('/api/ask', methods=['POST'])
async def a_ask(req):
    import anyio
    b = await req.json()
    return J(await anyio.to_thread.run_sync(ask, b.get('messages', [])))

@mcp.custom_route('/api/ask/status', methods=['GET'])
async def a_ask_status(req):
    if not llm_cfg()['url']:
        return J({'ok': False, 'reason': 'not configured'})
    if qp(req, 'probe'):
        import anyio
        return J(await anyio.to_thread.run_sync(ask_probe))
    try:
        return J({'ok': True, 'model': _model()})
    except Exception as e:
        return J({'ok': False, 'reason': re.sub(r'^<urlopen error (?:\[Errno -?\d+\] )?(.*)>$', r'\1', str(e))})

# ---------- MCP ----------
@mcp.tool()
def search_recipes(query: str = '', max_minutes: int = 0, tag: str = '', limit: int = 20) -> list:
    """Search the household recipe collection by words in title, ingredients or tags. max_minutes filters by the card's
    upper cooking time (0 = any). Results include how many ingredients are already in the pantry and what's missing."""
    return search(query, max_minutes, tag, limit)

@mcp.tool()
def get_recipe(recipe_id: int, servings: int = 2) -> dict:
    """Full recipe: ingredients with quantities for 2 or 4 servings, steps, tools, notes, customized options, links to
    step photos and the original scanned card."""
    return recipe_full(R[recipe_id], servings) if recipe_id in R else {'error': 'not found'}

@mcp.tool()
def what_can_we_make(max_missing: int = 0, max_minutes: int = 0) -> list:
    """Recipes makeable from the current pantry/fridge, or missing at most max_missing ingredients."""
    return can_make(max_missing, max_minutes)

@mcp.tool()
def recipes_using(ingredients: list[str], max_minutes: int = 0) -> list:
    """Recipes that use any of the given ingredients (e.g. leftovers you want to use up), most overlap first."""
    want = {canon(i) for i in ingredients}
    out = []
    for r in visible():
        sh = want & set(r['needs'])
        if sh and time_ok(r, max_minutes):
            out.append(dict(card(r), uses=sorted(sh)))
    return sorted(out, key=lambda c: (-len(c['uses']), -c['pct']))

@mcp.tool()
def list_ingredients(min_recipes: int = 1) -> list:
    """Every ingredient in the collection with the recipes that use it, most widely used first, plus store aisle and
    whether it's in the pantry. Use this to see what's common between recipes."""
    idx = ingredient_index()
    have = have_set()
    return [{'item': n, 'aisle': aisle(n), 'recipe_count': len(v), 'recipe_ids': v, 'in_pantry': n in have}
            for n, v in sorted(idx.items(), key=lambda kv: -len(kv[1])) if len(v) >= min_recipes]

@mcp.tool()
def plan_meals(count: int = 5, max_minutes: int = 0, must_include: list[int] = [], exclude: list[int] = [],
               use_pantry: bool = True, save: bool = False, servings: int = 2) -> dict:
    """Suggest `count` meals that share as many ingredients as possible (and use the pantry), with a combined,
    aisle-sorted shopping list. Set save=true to make it the household's current meal plan."""
    p = suggest_plan(count, max_minutes, must_include, exclude, use_pantry)
    if save:
        set_plan([c['id'] for c in p['recipes']], servings)
    return p

@mcp.tool()
def build_shopping_list(recipe_ids: list[int], servings: int = 2, skip_pantry: bool = True) -> dict:
    """Combine recipes into one shopping list: quantities summed by unit, grouped by aisle, pantry items left off,
    and items used by more than one meal flagged as shared."""
    return shopping_list(recipe_ids, servings, skip_pantry)

@mcp.tool()
def what_else_could_we_make(recipe_ids: list[int] = [], max_extra: int = 0) -> list:
    """If we buy the shopping list for these recipes (default: the current meal plan), which OTHER recipes could we
    also cook with those groceries plus the pantry? max_extra = how many additional items you're willing to buy (0 = auto: 3, widening to 5 if few results)."""
    return unlocks(recipe_ids or None, max_extra or None)

@mcp.tool()
def get_meal_plan() -> dict:
    """The household's current meal plan and its shopping list (with checked-off state)."""
    return get_plan()

@mcp.tool()
def set_meal_plan(recipe_ids: list[int], servings: int = 2) -> dict:
    """Replace the household's current meal plan (shown on the Meal plan page)."""
    return set_plan(recipe_ids, servings)

@mcp.tool()
def get_pantry() -> list:
    """What's in the house now (fridge, freezer, pantry). Salt, pepper, olive oil and water are always assumed."""
    return pantry()

@mcp.tool()
def update_pantry(add: list[str] = [], remove: list[str] = [], place: str = 'Pantry', use_soon: bool = False) -> list:
    """Add or remove ingredients from the pantry. place is Fridge, Freezer or Pantry. use_soon flags perishables."""
    return pantry_update(add, remove, place, use_soon if add else None)

@mcp.tool()
def log_cooked_meal(recipe_id: int, rating: int = 0, who: str = '', note: str = '', date: str = '') -> dict:
    """Record that a recipe was cooked (rating 1 = liked, -1 = didn't, 0 = no opinion). Removes it from the meal plan and
    deducts what it used from the pantry where amounts are known. date = YYYY-MM-DD (default today)."""
    return cooked(recipe_id, rating, who, note, date)

@mcp.tool()
def cooking_history(limit: int = 30) -> list:
    """Recently cooked meals with ratings. Use for favorites and 'haven't made in a while'."""
    return history(limit)

@mcp.tool()
def leftovers_and_use_ups() -> dict:
    """For the current meal plan: what will be left over after buying whole packages, and other recipes that use those
    leftovers (perishables first)."""
    p = get_plan()
    return {'leftovers': p['list']['leftovers'], 'use_ups': p['use_ups']}

@mcp.tool()
def schedule_meal(recipe_id: int, day: str) -> dict:
    """Put a recipe on a specific day (YYYY-MM-DD) in the meal plan, adding it if needed."""
    return plan_add(recipe_id, True, day)

@mcp.tool()
def add_to_shopping_list(item: str, amount: str = '', always: bool = False) -> dict:
    """Add a non-recipe item (paper towels, milk) to the shopping list. always=true keeps it on every week's list."""
    return extras_update(add=item, amount=amount, always=always)['list']['extras']

@mcp.tool()
def add_recipe_from_text(title: str, ingredients: str, steps: str, servings: int = 4, time_minutes: int = 0,
                         subtitle: str = '', tags: list[str] = [], source_url: str = '') -> dict:
    """Add a recipe from plain text: ingredients one per line ('1 1/2 cups rice'), steps one per paragraph. Quantities
    are scaled to 2 and 4 servings from `servings`. Use this to add several recipes in a row."""
    r = recipe_from_text(title, ingredients, steps, servings, subtitle=subtitle, tags=tags, source_url=source_url,
                         time_min=time_minutes or None, time_max=time_minutes or None)
    return add_recipe(r)

@mcp.tool()
def skipped_ingredients(add: list[str] = [], remove: list[str] = []) -> list:
    """Ingredients the household always leaves out (e.g. capers). They never go on the shopping list and don't count
    against a recipe's match. Call with no arguments to list them."""
    return skip_update(add, remove)

@mcp.tool()
def wrap_up_week(cooked_ids: list[int] = [], didnt_cook_ids: list[int] = []) -> dict:
    """Close out past days in the meal plan: log meals that were cooked (deducts the pantry) and drop ones that didn't
    happen. Meals still on the plan keep their days."""
    return wrap_up(cooked_ids, didnt_cook_ids)

@mcp.tool()
def favorite_recipe(recipe_id: int, on: bool = True) -> dict:
    """Heart (or un-heart) a recipe as a household favorite. Favorites show under the Favorites filter."""
    return set_fav(recipe_id, on)

@mcp.tool()
def list_basics() -> list:
    """Basics: sauces, dressings, flavored mayos, glazes and spice blends (e.g. a taco spice blend, a yum yum sauce) with ids;
    use get_recipe(id) for amounts and method. 'From the cards' = as printed on a card; 'Suggested home version' = estimate."""
    return [{'id': b['id'], 'title': b['title'], 'kind': b.get('basic_kind'), 'source': b['source'], 'used_in': b.get('used_in', [])} for b in basics()]

@mcp.tool()
def find_in_collection(term: str) -> dict:
    """Find a dish, sauce, blend or technique anywhere in the collection (titles, ingredients, steps, notes, basics)."""
    return find_in_recipes(term)

@mcp.tool()
def spice_blends() -> list:
    """Named spice blends and sauces (e.g. a taco seasoning) with their components, from the cards and added recipes."""
    return blends()

@mcp.tool()
def add_recipe_to_collection(recipe: dict) -> dict:
    """Add a new recipe. Fields: title (required), subtitle, time_min, time_max, servings [2,4], tags[],
    ingredients[{name, canonical, qty_2, qty_4, unit, group:'main'}], steps[{n,title,lines[]}], tools[], pantry[],
    notes[], source. Returns the stored recipe with its new id."""
    if not recipe.get('title'):
        return {'error': 'title required'}
    return add_recipe(recipe)

@mcp.custom_route('/{path:path}', methods=['GET'])
async def a_web(req):
    path = req.path_params.get('path') or 'index.html'
    p = os.path.normpath(os.path.join(WEB, path))
    if not p.startswith(WEB) or not os.path.isfile(p):
        p = os.path.join(WEB, 'index.html')
    return FileResponse(p, headers={'Cache-Control': 'no-cache'})

os.makedirs(RDIR, exist_ok=True)
os.makedirs(IMG, exist_ok=True)
load()
init_db()
if __name__ == '__main__':
    mcp.run(transport='streamable-http')
