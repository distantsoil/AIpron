"""Fill an empty AIpron with an invented household for screenshots and demos.
Usage: python3 tools/make_demo.py http://127.0.0.1:8000   (needs playwright + chrome for the illustrated photos)
Every recipe, name and picture here is made up; the pictures are drawn from scratch as SVG."""
import sys, json, random, base64, datetime, asyncio, urllib.request as U
B = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8000').rstrip('/') + '/api/'
def post(p, b): return json.load(U.urlopen(U.Request(B + p, json.dumps(b).encode(), {'content-type': 'application/json'})))
def get(p): return json.load(U.urlopen(B + p))

# title, subtitle, minutes, tags, colors (food palette), ingredients, steps
R = [
 ('Lemon Herb Chicken', 'with Crispy Potatoes & Green Beans', 40, 'chicken', ['#E8C26A', '#C9862E', '#7FA35B', '#F2E3A0'],
  '2 chicken thighs\n10 oz potatoes\n6 oz green beans\n1 lemon\n2 cloves garlic\n1 Tbsp butter\n2 tsp dried thyme',
  'Heat the oven to 450°F. Cut the potatoes into wedges, toss with oil, salt and pepper, and roast 25 to 30 minutes.\n\nSeason the chicken with thyme, salt and pepper. Sear skin side down 6 minutes, flip, and cook 5 to 6 minutes more.\n\nAdd the green beans to the potato tray for the last 10 minutes.\n\nMelt the butter with the garlic and lemon juice. Spoon over the chicken and serve.'),
 ('Ginger Pork Lettuce Wraps', 'with Quick-Pickled Carrots', 25, 'pork, quick', ['#B5652B', '#E99A4B', '#8CC063', '#F4C27A'],
  '10 oz ground pork\n1 head butter lettuce\n2 carrots\n1 Tbsp ginger, minced\n2 scallions\n2 Tbsp hoisin sauce\n1 Tbsp rice vinegar\n1 Tbsp soy sauce',
  'Shred the carrots and toss with the rice vinegar and a pinch of salt.\n\nBrown the pork 5 to 6 minutes, breaking it up. Add the ginger and scallion whites and cook 1 minute.\n\nStir in the hoisin and soy sauce. Spoon into lettuce cups and top with carrots and scallion greens.'),
 ('Sheet-Pan Salmon', 'with Miso Butter & Broccoli', 30, 'fish, sheet pan', ['#F08A5D', '#E8B49A', '#5E9E4E', '#F5E6C8'],
  '2 salmon fillets\n8 oz broccoli\n1 Tbsp white miso paste\n1 Tbsp butter\n1 tsp honey\n1 Tbsp sesame seeds\n1 cup jasmine rice',
  'Cook the rice. Heat the oven to 425°F.\n\nToss the broccoli with oil and salt and roast 10 minutes.\n\nMash the miso, butter and honey. Add the salmon to the tray, spread with the miso butter, and roast 10 to 12 minutes.\n\nSprinkle with sesame seeds and serve over rice.'),
 ('Black Bean Tacos', 'with Charred Corn & Lime Crema', 25, 'vegetarian, quick, mexican', ['#3B2E3A', '#F2C14E', '#7DB35E', '#F7F3E3'],
  '1 can black beans\n1 ear corn\n6 corn tortillas\n1 avocado\n1 lime\n1/4 cup sour cream\n2 tsp taco seasoning\n1/4 cup cilantro',
  'Char the corn in a dry pan 4 to 5 minutes, then cut it off the cob.\n\nWarm the beans with the taco seasoning and a splash of water, mashing a few.\n\nStir lime juice into the sour cream. Warm the tortillas.\n\nFill the tortillas with beans, corn and avocado. Top with crema and cilantro.'),
 ('Creamy Tomato Orzo', 'with Spinach & Parmesan', 30, 'vegetarian, pasta', ['#D9472B', '#F2A65A', '#4E8B3A', '#F6E7C1'],
  '3/4 cup orzo\n1 can crushed tomatoes\n2 oz baby spinach\n1/4 cup heavy cream\n1/4 cup parmesan\n1 shallot\n2 cloves garlic\n1 tsp crushed red pepper flakes',
  'Cook the shallot and garlic in oil 2 minutes.\n\nAdd the orzo, tomatoes and 1 cup water. Simmer, stirring, 10 to 12 minutes.\n\nStir in the cream, spinach and half the parmesan. Top with the rest and the pepper flakes.'),
 ('Sesame Beef Noodles', 'with Snap Peas', 25, 'beef, quick, noodles', ['#6B3E26', '#C98B4A', '#79B85A', '#E9D3A2'],
  '8 oz flank steak\n6 oz udon noodles\n4 oz sugar snap peas\n2 Tbsp soy sauce\n1 Tbsp sesame oil\n1 tsp light brown sugar\n2 scallions\n1 tsp sesame seeds',
  'Slice the steak thinly across the grain.\n\nCook the noodles and drain.\n\nSear the steak 2 minutes, add the snap peas and cook 2 minutes more.\n\nToss with the noodles, soy sauce, sesame oil and sugar. Top with scallions and sesame seeds.'),
 ('Chickpea Coconut Curry', 'with Basmati Rice', 35, 'vegetarian, curry', ['#E3A33B', '#F5D27A', '#5B9A45', '#FBF3DC'],
  '1 can chickpeas\n1 can coconut milk\n1 Tbsp yellow curry paste\n1 yellow onion\n2 oz baby spinach\n1 cup basmati rice\n1 lime',
  'Cook the rice.\n\nSoften the onion in oil 5 minutes. Stir in the curry paste for 1 minute.\n\nAdd the chickpeas and coconut milk and simmer 10 minutes. Stir in the spinach and a squeeze of lime.'),
 ('Turkey Meatball Spaghetti', 'with Garlic Bread', 40, 'turkey, pasta', ['#B8412E', '#E0784B', '#D9B26F', '#F3E1B5'],
  '10 oz ground turkey\n6 oz spaghetti\n1 can crushed tomatoes\n1/4 cup panko breadcrumbs\n1/4 cup parmesan\n1 baguette\n3 cloves garlic\n1 tsp italian seasoning',
  'Mix the turkey, panko, half the parmesan, italian seasoning, salt and pepper. Roll into 10 meatballs.\n\nBrown the meatballs 6 minutes, add the tomatoes and simmer 12 minutes.\n\nCook the spaghetti. Toast the baguette with garlic butter.\n\nToss the pasta with the sauce and top with the remaining parmesan.'),
 ('Shrimp Fried Rice', 'with Peas & Egg', 20, 'shrimp, quick', ['#F29E7B', '#F7D774', '#8CC86A', '#F3EBD6'],
  '8 oz shrimp\n2 cups cooked white rice\n2 eggs\n1/2 cup frozen peas\n2 scallions\n2 Tbsp soy sauce\n1 tsp sesame oil',
  'Scramble the eggs in a hot pan and set aside.\n\nCook the shrimp 2 to 3 minutes and set aside.\n\nFry the rice 4 minutes until crisp in spots. Add the peas, soy sauce, eggs and shrimp. Finish with sesame oil and scallions.'),
 ('Roasted Veggie Quinoa Bowls', 'with Lemon Tahini', 35, 'vegetarian, bowls', ['#9C5BA8', '#E3A03B', '#6FAF55', '#F1E6C4'],
  '3/4 cup quinoa\n1 sweet potato\n1 red onion\n1 can chickpeas\n2 oz arugula\n2 Tbsp tahini\n1 lemon',
  'Heat the oven to 425°F. Cube the sweet potato, slice the onion and roast with the chickpeas 25 minutes.\n\nCook the quinoa.\n\nWhisk the tahini with lemon juice and water until pourable.\n\nBuild bowls of quinoa, arugula and roasted vegetables. Drizzle with tahini.'),
 ('Chicken Fajita Bowls', 'with Cilantro Rice', 30, 'chicken, mexican, bowls', ['#C7612F', '#E8C547', '#5FA04E', '#F4E8CF'],
  '2 chicken breasts\n2 bell peppers\n1 yellow onion\n1 cup long grain white rice\n2 tsp chili powder\n1 lime\n1/4 cup cilantro\n1/4 cup sour cream',
  'Cook the rice and stir in chopped cilantro and lime zest.\n\nSlice the chicken, peppers and onion. Toss with chili powder, salt and oil.\n\nCook the vegetables 6 minutes, then the chicken 6 to 7 minutes.\n\nServe over the rice with sour cream and lime.'),
 ('Mushroom Risotto', 'with Thyme & Parmesan', 45, 'vegetarian, rice', ['#8A6A4F', '#C9AE86', '#6D8F4E', '#F3EAD8'],
  '3/4 cup arborio rice\n8 oz mushrooms\n1 shallot\n3 cups vegetable broth\n1/4 cup dry white wine\n1/3 cup parmesan\n1 Tbsp butter\n1 tsp fresh thyme',
  'Brown the mushrooms in butter 6 minutes and set aside.\n\nSoften the shallot, add the rice and toast 1 minute. Add the wine.\n\nAdd warm broth a ladle at a time, stirring, for 18 to 20 minutes.\n\nStir in the mushrooms, parmesan and thyme.'),
]
BASICS = [
 ('Lime Crema', 'sauce', 'about ⅓ cup', 'Black Bean Tacos, Chicken Fajita Bowls', '1/4 cup sour cream\n1 lime\n1 pinch kosher salt', 'Stir the sour cream with the lime zest, juice and salt.', 'Keeps 3 days in the fridge.'),
 ('Everyday Taco Spice', 'blend', 'about 3 Tbsp', 'Black Bean Tacos', '1 Tbsp chili powder\n2 tsp cumin\n1 tsp smoked paprika\n1 tsp garlic powder\n1/2 tsp onion powder\n1/2 tsp dried oregano', 'Mix everything in a jar.', 'Keeps for months in a sealed jar.'),
]

def plate_svg(seed, colors):
    rnd = random.Random(seed)
    bg = rnd.choice(['#E9E2D4', '#DDE5DA', '#E6DCCF', '#D9E0E6', '#EADFD8'])
    parts = [f'<rect width="1200" height="750" fill="{bg}"/>',
             '<g opacity=".18">' + ''.join(f'<rect x="{x}" y="0" width="14" height="750" fill="#fff"/>' for x in range(0, 1200, 60)) + '</g>',
             '<ellipse cx="610" cy="395" rx="330" ry="318" fill="#000" opacity=".12"/>',
             '<circle cx="600" cy="375" r="320" fill="#FBFAF7"/><circle cx="600" cy="375" r="250" fill="#F3F1EC"/>']
    for k in range(9):
        a = rnd.uniform(0, 6.283); d = rnd.uniform(0, 150)
        import math
        x, y = 600 + d * math.cos(a), 375 + d * math.sin(a)
        rx, ry = rnd.uniform(55, 120), rnd.uniform(40, 90)
        parts.append(f'<ellipse cx="{x:.0f}" cy="{y:.0f}" rx="{rx:.0f}" ry="{ry:.0f}" fill="{colors[k % 3]}" transform="rotate({rnd.uniform(0,180):.0f} {x:.0f} {y:.0f})"/>')
    for k in range(26):
        a = rnd.uniform(0, 6.283); d = rnd.uniform(0, 200)
        import math
        parts.append(f'<circle cx="{600 + d * math.cos(a):.0f}" cy="{375 + d * math.sin(a):.0f}" r="{rnd.uniform(5, 11):.0f}" fill="{colors[2] if k % 3 else colors[3]}"/>')
    parts.append(f'<g transform="translate({rnd.choice([170, 1030])} {rnd.choice([150, 600])}) rotate({rnd.uniform(-30, 30):.0f})"><path d="M-60 0 A60 60 0 0 1 60 0 Z" fill="#F4D35E"/><path d="M-48 0 A48 48 0 0 1 48 0 Z" fill="#F9E79F"/></g>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="750" viewBox="0 0 1200 750">{"".join(parts)}</svg>'

async def photos():
    from playwright.async_api import async_playwright
    out = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome'); pg = await b.new_page(viewport={'width': 1200, 'height': 750})
        for i, r in enumerate(R):
            await pg.set_content(f'<html><body style="margin:0">{plate_svg(i * 7 + 3, r[4])}</body></html>')
            out.append('data:image/jpeg;base64,' + base64.b64encode(await pg.screenshot(type='jpeg', quality=82)).decode())
        await b.close()
    return out

pics = asyncio.run(photos())
ids = {}
for (t, sub, mins, tags, _, ings, steps), pic in zip(R, pics):
    r = post('add', {'title': t, 'subtitle': sub, 'servings': 2, 'time_min': mins - 5, 'time_max': mins, 'tags': tags, 'ingredients': ings, 'steps': steps, 'photo': pic})
    ids[t] = r['id']
for name, kind, makes, used, ings, steps, note in BASICS:
    post('add', {'kind': 'basic', 'title': name, 'basic_kind': kind, 'makes': makes, 'used_in': used, 'ingredients': ings, 'steps': steps, 'notes': note})
post('settings', {'people': 'Alex, Jordan', 'units': 'us'})
post('pantry', {'add': ['garlic', 'yellow onions', 'shallots', 'lemons', 'butter', 'eggs', 'parmesan cheese', 'sour cream'], 'place': 'Fridge'})
post('pantry', {'add': ['long grain white rice', 'jasmine rice', 'soy sauce', 'sesame oil', 'honey', 'crushed tomatoes', 'chili powder', 'cumin', 'dried thyme', 'panko breadcrumbs', 'tahini'], 'place': 'Pantry'})
post('pantry', {'add': ['frozen peas', 'shrimp'], 'place': 'Freezer'})
post('pantry', {'add': ['baby spinach'], 'place': 'Fridge', 'use_soon': True})
post('pantry', {'skip_add': ['cilantro']})
today = datetime.date.today(); mon = today - datetime.timedelta(days=today.weekday())
plan = [('Lemon Herb Chicken', 0), ('Ginger Pork Lettuce Wraps', 1), ('Sheet-Pan Salmon', 3), ('Chickpea Coconut Curry', None), ('Black Bean Tacos', 4)]
for t, off in plan:
    post('plan', {'toggle': ids[t], 'on': True, 'week': mon.isoformat()})
    if off is not None:
        post('plan', {'day_for': ids[t], 'day': (today + datetime.timedelta(days=off)).isoformat()})
for t, rating, back in [('Shrimp Fried Rice', 1, 3), ('Creamy Tomato Orzo', 0, 6), ('Turkey Meatball Spaghetti', 1, 9), ('Shrimp Fried Rice', 1, 15)]:
    post('cooked', {'recipe_id': ids[t], 'rating': rating, 'who': 'Alex', 'date': (today - datetime.timedelta(days=back)).isoformat(), 'deduct': False})
for f in ('Sheet-Pan Salmon', 'Shrimp Fried Rice', 'Turkey Meatball Spaghetti'):
    post('fav', {'id': ids[f], 'on': True})
lst = get('plan?week=' + mon.isoformat())['list']['to_buy']
for i in lst[:4]:
    post('plan', {'check': f"{mon.isoformat()}|{i['item']}", 'on': True})
post('plan', {'extra': 'paper towels', 'amount': '', 'always': False})
print('demo ready:', len(ids), 'recipes,', len(lst), 'list items')
