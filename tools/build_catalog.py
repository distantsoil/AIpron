"""Builds app/catalog/ingredients.json: a generic starter catalog so a new AIpron install can match names, sort the
list by aisle and know how long things keep. Nothing here is specific to one household or meal kit.
Format per line: name | other names; separated | shelf days (optional, else the section default).
Run: python3 tools/build_catalog.py [path/to/packages.json to borrow generic US pack sizes]"""
import json, sys, os

# section: (type, aisle, default shelf days, lines)
S = {}
def sec(key, typ, aisle, shelf, body):
    S[key] = (typ, aisle, shelf, [l.strip() for l in body.strip().splitlines() if l.strip()])

sec('meat', 'meat', 'Meat & seafood', 2, """
chicken breasts|boneless skinless chicken breasts;chicken breast
chicken thighs|boneless skinless chicken thighs;chicken thigh
chicken drumsticks|drumsticks
chicken wings|wings
whole chicken|roasting chicken|2
ground chicken
ground turkey
ground beef|minced beef;beef mince
ground pork|minced pork;pork mince
ground lamb|minced lamb
steak|beef steak
flank steak
skirt steak
sirloin steak|top sirloin
ribeye steak|ribeye
strip steak|new york strip
beef chuck|chuck roast;stew beef|3
thinly sliced beef|shaved beef
pork chops|pork chop|3
pork tenderloin|3
pork shoulder|pork butt|3
pork roast|3
bacon|bacon slices|7
pancetta|7
prosciutto|7
ham|deli ham|5
italian sausage|sweet italian sausage|5
hot italian pork sausage|hot italian sausage|5
pork chorizo|chorizo|5
lamb chops|3
turkey breast|3
deli turkey|sliced turkey|5
""")
sec('seafood', 'seafood', 'Meat & seafood', 2, """
salmon fillets|salmon;salmon fillet
cod fillets|cod;cod fillet
tilapia fillets|tilapia
halibut fillets|halibut
white fish fillets|white fish;flaky white fish
shrimp|prawns;large shrimp;peeled shrimp
scallops|sea scallops
tuna steaks|ahi tuna
canned tuna|tuna;tinned tuna|730
mussels|1
clams|1
crab meat|lump crab|3
""")
sec('plant', 'protein', 'Produce', 7, """
extra firm tofu|tofu;firm tofu
tempeh|14
eggs|egg;large eggs|28
""")
sec('produce', 'vegetable', 'Produce', 7, """
yellow onions|onion;onions;yellow onion|30
red onions|red onion|30
white onions|white onion|30
sweet onions|vidalia onion|30
shallots|shallot|30
scallions|green onions;spring onions;scallion;green onion
leeks|leek|10
garlic|garlic cloves;clove garlic;cloves garlic;head of garlic|60
ginger|fresh ginger;ginger root|21
carrots|carrot|21
celery|celery stalks;celery stalk|14
potatoes|potato;yukon gold potatoes;gold potatoes|30
russet potatoes|russet potato;baking potatoes|30
red potatoes|baby red potatoes|30
sweet potatoes|sweet potato;yams|30
fingerling potatoes|21
bell peppers|bell pepper;red bell pepper;green bell pepper;sweet pepper
jalapeno peppers|jalapeno;jalapeño;jalapeños
poblano peppers|poblano;poblano pepper
serrano peppers|serrano;serrano chile
habanero peppers|habanero
shishito peppers|shishitos|5
mini sweet peppers|baby bell peppers
tomatoes|tomato;roma tomatoes;vine tomatoes
grape tomatoes|cherry tomatoes;grape tomato
tomatillos|tomatillo|14
cucumbers|cucumber;english cucumber
persian cucumbers|mini cucumbers
zucchini|courgette;zucchinis
yellow squash|summer squash
butternut squash|30
acorn squash|30
spaghetti squash|30
eggplant|aubergine;eggplants
broccoli|broccoli florets;broccoli crowns
cauliflower|cauliflower florets
romanesco cauliflower|romanesco
green beans|haricots verts;string beans
snow peas|5
sugar snap peas|snap peas|5
asparagus|5
brussels sprouts|brussels sprout|10
cabbage|green cabbage|21
red cabbage|purple cabbage|21
napa cabbage|chinese cabbage|10
shredded cabbage and carrots|coleslaw mix|5
baby bok choy|bok choy|5
kale|lacinato kale;curly kale;tuscan kale|5
baby spinach|spinach|5
arugula|rocket|4
romaine lettuce|romaine;romaine hearts|7
butter lettuce|bibb lettuce|5
spring mix|mixed greens;salad greens|5
mushrooms|cremini mushrooms;baby bella mushrooms;white mushrooms|5
shiitake mushrooms|shiitakes|5
portobello mushrooms|portobellos|5
corn|corn on the cob;ears of corn|3
radishes|radish|10
beets|beet|21
turnips|turnip|21
parsnips|parsnip|21
fennel|fennel bulb|10
artichokes|artichoke|7
okra|4
peas|green peas;english peas|3
avocados|avocado|5
""")
sec('herb', 'herb', 'Produce', 5, """
cilantro|coriander leaves;fresh cilantro
parsley|flat-leaf parsley;italian parsley;fresh parsley
basil|fresh basil;basil leaves
mint|fresh mint;mint leaves
dill|fresh dill
chives|fresh chives
thyme|fresh thyme|10
rosemary|fresh rosemary|10
sage|fresh sage|7
oregano|fresh oregano|7
tarragon|fresh tarragon
lemongrass|10
""")
sec('fruit', 'fruit', 'Produce', 7, """
lemons|lemon;lemon juice;lemon zest|21
limes|lime;lime juice;lime zest|21
navel oranges|orange;oranges|21
apples|apple|30
pears|pear|7
bananas|banana|5
strawberries|4
blueberries|5
raspberries|3
grapes|7
peaches|peach|5
mangoes|mango|5
pineapple|5
pomegranate|pomegranate seeds|14
medjool dates|dates|60
""")
sec('dairy', 'dairy', 'Dairy & eggs', 10, """
butter|unsalted butter;salted butter|60
milk|whole milk;2% milk|7
heavy cream|cream;heavy whipping cream;whipping cream|10
half and half|half-and-half|10
buttermilk|10
sour cream|14
greek yogurt|plain greek yogurt;yogurt|14
creme fraiche|crème fraîche|14
cream cheese|14
mascarpone|7
ricotta|ricotta cheese|7
labneh|10
""")
sec('cheese', 'cheese', 'Dairy & eggs', 30, """
parmesan cheese|parmesan;parmigiano reggiano;grated parmesan;shredded parmesan
romano cheese|pecorino romano;pecorino
white cheddar cheese|white cheddar
cheddar cheese|cheddar;sharp cheddar;shredded cheddar
monterey jack cheese|monterey jack;jack cheese
pepper jack cheese|pepper jack
mozzarella cheese|mozzarella;shredded mozzarella
fresh mozzarella|mozzarella balls;bocconcini|7
feta cheese|feta;crumbled feta|14
goat cheese|chevre;chèvre|14
blue cheese|gorgonzola;crumbled blue cheese|21
gruyere cheese|gruyère;gruyere
swiss cheese|swiss
provolone cheese|provolone
smoked gouda|gouda
cotija cheese|cotija|21
queso fresco|10
halloumi|21
burrata|5
""")
sec('grain', 'grain', 'Pasta, rice & grains', 365, """
long grain white rice|white rice;rice;jasmine rice;basmati rice
brown rice
sushi rice|short grain rice
carnaroli rice|arborio rice;risotto rice
quinoa
couscous
pearl couscous|israeli couscous
farro
pearled barley|barley
bulgur|bulgur wheat
polenta|cornmeal
rolled oats|oats;old fashioned oats
""")
sec('pasta', 'pasta', 'Pasta, rice & grains', 365, """
spaghetti
linguine
fettuccine
penne|penne rigate
rigatoni
orecchiette
fusilli|rotini
orzo
mafalda pasta|mafaldine
lasagna noodles
egg noodles
gnocchi|potato gnocchi|60
fresh pasta|fresh fettuccine|14
lo mein noodles|14
ramen noodles|instant ramen
udon noodles|udon
rice noodles|rice vermicelli;pad thai noodles
soba noodles|soba
wonton noodles|14
""")
sec('bread', 'bread', 'Bakery & tortillas', 5, """
flour tortillas|tortillas;flour tortilla|14
corn tortillas|corn tortilla|14
pocketless pitas|pita;pitas;pita bread|7
naan|naan bread|7
baguettes|baguette;french bread|3
sourdough bread|sourdough|5
sandwich bread|bread;sliced bread|7
burger buns|hamburger buns;buns|7
brioche buns|7
challah buns|5
ciabatta|ciabatta rolls|4
english muffins|10
""")
sec('canned', 'canned', 'Canned & jarred', 730, """
black beans|canned black beans
pinto beans
cannellini beans|white beans;great northern beans
kidney beans|red kidney beans
chickpeas|garbanzo beans;garbanzos
lentils|green lentils;brown lentils;red lentils
crushed tomatoes|canned crushed tomatoes
diced tomatoes|canned diced tomatoes
whole peeled tomatoes|san marzano tomatoes;canned tomatoes
tomato sauce
tomato paste|180
coconut milk|canned coconut milk
chicken bone broth|chicken broth;chicken stock|365
vegetable broth|vegetable stock|365
beef broth|beef stock|365
roasted red peppers|roasted red pepper|365
capers
castelvetrano olives|green olives
kalamata olives|black olives;olives
artichoke hearts
chipotle peppers in adobo|chipotles in adobo|365
pickled jalapenos|pickled jalapeños
pickle chips|pickles;dill pickles
sun-dried tomatoes|sundried tomatoes
""")
sec('condiment', 'condiment', 'Sauces & condiments', 365, """
soy sauce|shoyu
tamari
fish sauce
oyster sauce
hoisin sauce|hoisin
sriracha
hot sauce|louisiana hot sauce
gochujang|korean chili paste
sambal oelek|sambal
chili crisp|chili oil crisp
sweet chili sauce|thai sweet chili sauce
worcestershire sauce|worcestershire
dijon mustard|dijon
whole grain mustard|grainy mustard
yellow mustard|mustard
ketchup
mayonnaise|mayo
barbecue sauce|bbq sauce
ranch dressing|ranch
tahini|sesame paste
peanut butter|creamy peanut butter
miso|white miso paste;white miso;miso paste
harissa paste|harissa
calabrian chile paste|calabrian chiles
chipotle chile paste
yellow curry paste
red curry paste
green curry paste
ponzu sauce|ponzu
teriyaki sauce|teriyaki
salsa|jarred salsa|30
basil pesto|pesto|14
honey
maple syrup|pure maple syrup
agave|agave nectar
yuzu kosho
""")
sec('oil', 'oil', 'Sauces & condiments', 365, """
olive oil|extra virgin olive oil;evoo
vegetable oil|canola oil;neutral oil;cooking oil
sesame oil|toasted sesame oil
avocado oil
coconut oil
cooking spray|nonstick spray
""")
sec('vinegar', 'vinegar', 'Sauces & condiments', 730, """
rice vinegar|rice wine vinegar;seasoned rice vinegar
red wine vinegar
white wine vinegar
apple cider vinegar|cider vinegar
balsamic vinegar|balsamic
sherry vinegar
white vinegar|distilled vinegar
black vinegar|chinkiang vinegar
mirin
dry white wine|white wine|30
dry red wine|red wine|30
""")
sec('spice', 'spice', 'Spices & blends', 730, """
kosher salt|salt;sea salt;table salt
black pepper|pepper;ground black pepper;freshly ground black pepper
paprika|sweet paprika
smoked paprika|pimenton;pimentón
cumin|ground cumin
cumin seeds|whole cumin
coriander|ground coriander
coriander seeds
chili powder
chipotle chile powder|chipotle powder
ancho chile powder|ancho powder
cayenne pepper|cayenne;ground cayenne
crushed red pepper flakes|red pepper flakes;chili flakes;chile flakes
garlic powder|granulated garlic
onion powder
dried oregano
dried thyme
dried basil
dried rosemary
italian seasoning|italian herbs
herbes de provence
bay leaves|bay leaf
ground cinnamon|cinnamon
cinnamon sticks
ground nutmeg|nutmeg
ground ginger
ground turmeric|turmeric
ground cardamom|cardamom
ground allspice|allspice
ground cloves|cloves
curry powder|madras curry powder
garam masala
five spice powder|chinese five spice
za'atar|zaatar
sumac
everything bagel seasoning
old bay seasoning|old bay
taco seasoning
cajun seasoning|creole seasoning
mustard seeds|yellow mustard seeds
fennel seeds
sesame seeds|toasted sesame seeds
black sesame seeds
sichuan peppercorns|szechuan peppercorns
dried chiles|dried red chiles;arbol chiles
vanilla extract|vanilla
""")
sec('baking', 'baking', 'Baking', 365, """
all-purpose flour|flour;ap flour
bread flour
whole wheat flour
rice flour
cornstarch|corn starch
baking powder
baking soda|bicarbonate of soda
sugar|granulated sugar;white sugar
light brown sugar|brown sugar;dark brown sugar
powdered sugar|confectioners sugar;icing sugar
panko breadcrumbs|panko;panko bread crumbs
breadcrumbs|bread crumbs;italian breadcrumbs
active dry yeast|yeast
chocolate chips|semisweet chocolate chips
cocoa powder|unsweetened cocoa
""")
sec('nut', 'nut', 'Nuts & dried fruit', 180, """
sliced almonds|almonds;slivered almonds
roasted peanuts|peanuts
cashews|roasted cashews
walnuts|walnut pieces
pecans|pecan pieces
pistachios|shelled pistachios
pine nuts
pepitas|pumpkin seeds
roasted sunflower seeds|sunflower seeds
golden raisins|raisins
dried cranberries|craisins
dried currants|currants
dried figs
dried apricots
""")
sec('frozen', 'frozen', 'Frozen', 180, """
frozen peas
frozen corn
frozen spinach
frozen edamame|edamame;shelled edamame
frozen dumplings|potstickers
""")

def build(pk):
    out = {}
    for key, (typ, aisle, shelf, lines) in S.items():
        for l in lines:
            parts = [p.strip() for p in l.split('|')]
            name = parts[0]
            nums = [p for p in parts[1:] if p.isdigit()]
            words = [p for p in parts[1:] if p and not p.isdigit()]
            aka = [a.strip() for a in (words[0].split(';') if words else []) if a.strip()]
            days = int(nums[0]) if nums else shelf
            e = {'type': typ, 'aisle': aisle, 'shelf_days': days}
            if aka:
                e['aka'] = aka
            if name in pk and pk[name].get('size'):
                e['pack'] = {k: pk[name][k] for k in ('size', 'unit', 'label') if k in pk[name]}
            assert name not in out, name
            out[name] = e
    return out

if __name__ == '__main__':
    pk = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else {}
    cat = build(pk)
    seen = {}
    for n, e in cat.items():
        for a in [n] + e.get('aka', []):
            assert a not in seen or seen[a] == n, f'{a} in {seen.get(a)} and {n}'
            seen[a] = n
    dst = os.path.join(os.path.dirname(__file__), '..', 'app', 'catalog', 'ingredients.json')
    json.dump(cat, open(dst, 'w'), indent=0, ensure_ascii=False, sort_keys=True)
    print(len(cat), 'ingredients,', len(seen), 'names,', sum('pack' in e for e in cat.values()), 'with pack sizes')
