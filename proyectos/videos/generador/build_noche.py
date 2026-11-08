import json, os, re

OUT = "/tmp/claude-0/-home-user-Pastillero2/a339b319-10ea-55e0-a9c1-205c219dbd1c/scratchpad/noche"

def L(text, tts, scene):
    return {"text": text, "tts": tts, "scene": scene}

videos = []

# ---------------- 1. Channel Tunnel ----------------
videos.append({
 "slug": "channel-tunnel-never-floods",
 "niche": "engineering",
 "voice": "af_bella",
 "accent": [0, 168, 232],
 "hook": "A train tunnel sits under the sea and never floods. Here's why.",
 "lines": [
  L("A train tunnel sits under the sea and never floods. Here's why.",
    "A train tunnel sits under the sea and never floods. Here's why.",
    {"type":"text","big":"40 m","small":"of rock between the trains and the English Channel"}),
  L("50 km of tunnel. 38 km of it under open water.",
    "Fifty kilometers of tunnel. Thirty-eight of them run under open water.",
    {"type":"compare","left":{"label":"Total length","value":"50 km"},"right":{"label":"Under the sea","value":"38 km"}}),
  L("The secret isn't steel. It's a rock layer called chalk marl.",
    "The secret is not steel. It's a layer of rock called chalk marl.",
    {"type":"text","big":"Chalk marl","small":"soft to dig, nearly waterproof"}),
  L("The boring machines stayed inside that layer, about 40 m below the seabed.",
    "Engineers steered the boring machines to stay inside that layer, about forty meters below the seabed.",
    {"type":"counter","label":"Depth below the seabed","from":0,"to":40,"unit":"m","format":"int"}),
  L("Chalk marl cuts easily but lets almost no water through.",
    "Chalk marl cuts easily, but it lets almost no water through. The sea stays above you.",
    {"type":"flow","steps":["Seawater","Seabed","40 m of chalk marl","Tunnel"]}),
  L("Three tunnels: two for trains, one service tunnel in the middle.",
    "There are three tunnels: two for trains, and a smaller service tunnel in the middle for air and access.",
    {"type":"bars","unit":"m wide","items":[{"label":"Rail tunnel","value":7.6},{"label":"Service tunnel","value":4.8},{"label":"Rail tunnel","value":7.6}]}),
  L("Some water still seeps in: groundwater mixed with seawater.",
    "Some water still seeps in through cracks: groundwater mixed with seawater.",
    {"type":"text","big":"Seepage","small":"groundwater + seawater through tiny cracks"}),
  L("It runs to 6 drainage stations. Pumps push it back to the coast, 24/7.",
    "It runs to six drainage stations, where pumps push it back to the coast, around the clock.",
    {"type":"flow","steps":["Seepage","Drains","6 pump stations","Pipe to the coast","Back to the sea"]}),
  L("The water is checked constantly, because salt would eat the pumps.",
    "The water is checked constantly, because salt would eat the pumps.",
    {"type":"text","big":"24/7","small":"water monitored to protect the pumps from corrosion"}),
  L("No steel shell holds back the sea. The rock does. Pumps handle the rest.",
    "No steel shell holds back the sea. The rock does, and the pumps handle the rest. Follow for more engineering secrets.",
    {"type":"text","big":"Rock + pumps","small":"Follow for more engineering secrets"}),
 ],
 "title": "Why the Channel Tunnel Never Floods (40 m Under the Sea)",
 "description": "The Channel Tunnel runs 38 km under open water, about 40 m below the seabed, inside a layer of chalk marl that lets almost no water through. What does seep in is collected at drainage stations and pumped back to the coast around the clock.\nSources: Getlink (Channel Tunnel facts), Institution of Civil Engineers, Eurotunnel/LeShuttle tunnel facts, Bouygues Construction, Process Engineering (Eurotunnel water monitoring).",
 "hashtags": ["#ChannelTunnel","#Engineering","#Tunnel","#HowItWorks","#Shorts"],
 "sources": [
  {"claim":"Total length about 50.45 km; undersea section 37.9 km, the longest undersea stretch of any tunnel","url":"https://www.getlinkgroup.com/uk/the-channel-tunnel/ ; https://ice.org.uk/what-is-civil-engineering/infrastructure-projects/the-channel-tunnel ; https://www.discoveryuk.com/?p=23587015","estado":"CORROBORADO"},
  {"claim":"Tunnels run on average about 40 m below the seabed","url":"https://www.leshuttle.com/uk/build/the-channel-tunnel-interesting-facts/ ; https://processengineering.co.uk/article/1298669/eurotunnel-monitors-water-40m-under-the-seabed","estado":"CORROBORADO"},
  {"claim":"Route follows the chalk marl layer, chosen for strength, low permeability and ease of excavation","url":"https://www.dlubal.com/en/news-and-events/news/blog/000202 ; https://ice.org.uk/what-is-civil-engineering/infrastructure-projects/the-channel-tunnel ; https://www.leshuttle.com/uk/build/the-channel-tunnel-interesting-facts/","estado":"CORROBORADO"},
  {"claim":"Three tunnels: two rail tunnels 7.6 m in diameter and a central service tunnel 4.8 m in diameter","url":"https://www.bouygues-construction.com/en/achievements/channel-tunnel ; https://www.getlinkgroup.com/uk/the-channel-tunnel/","estado":"CORROBORADO"},
  {"claim":"Water (groundwater mixed with seawater) is collected at six drainage/pumping stations and pumped to the coast; it is continuously monitored to protect pumps and pipes from corrosion","url":"https://processengineering.co.uk/article/1298669/eurotunnel-monitors-water-40m-under-the-seabed ; https://fr.slideshare.net/junaidawally/3-tunnels-tunnel-sous-la-manche-c","estado":"CORROBORADO"},
  {"claim":"Lowest point of the tunnel (75 m below sea level vs 75 m below seabed / 115 m below sea level): sources conflict","url":"https://www.leshuttle.com/uk/build/the-channel-tunnel-interesting-facts/ ; https://www.citizendailypost.com/faq/how-deep-is-the-eurotunnel-under-the-sea/","estado":"SIN VERIFICAR (no entra al guion)"},
  {"claim":"UK-side pumping stations with four 3.3 kV pumps of 1,000 m3/h each","url":"https://www.leshuttle.com/uk/travelling-with-us/safety-and-security/","estado":"SIN VERIFICAR (una sola fuente, no entra al guion)"},
 ],
})

# ---------------- 2. Rule of 72 ----------------
videos.append({
 "slug": "rule-of-72-money-doubles",
 "niche": "business",
 "voice": "am_adam",
 "accent": [46, 204, 113],
 "hook": "One number tells you when your money doubles. It's seventy-two.",
 "lines": [
  L("One number tells you when your money doubles. It's 72.",
    "One number tells you when your money doubles. It's seventy-two.",
    {"type":"text","big":"72","small":"the number that tells you when money doubles"}),
  L("72 ÷ your yearly return = roughly the years it takes to double.",
    "Take seventy-two. Divide it by your yearly return. That's roughly how many years it takes to double.",
    {"type":"flow","steps":["72","÷ yearly return %","= years to double"]}),
  L("Example: 8% a year. 72 ÷ 8 = 9. Your money doubles in about 9 years.",
    "Example: eight percent a year. Seventy-two divided by eight is nine. Your money doubles in about nine years.",
    {"type":"counter","label":"Years to double at 8%","from":0,"to":9,"unit":"years","format":"int"}),
  L("Start with $1,000. Year 9: $2,000. Year 18: $4,000. Year 27: $8,000.",
    "Start with one thousand dollars. Year nine: two thousand. Year eighteen: four thousand. Year twenty-seven: eight thousand.",
    {"type":"timeline","events":[{"year":"Year 0","label":"$1,000"},{"year":"Year 9","label":"$2,000"},{"year":"Year 18","label":"$4,000"},{"year":"Year 27","label":"$8,000"}]}),
  L("At 6%, doubling takes 12 years. At 3%, 24 years.",
    "At six percent, doubling takes twelve years. At three percent, twenty-four.",
    {"type":"bars","unit":"years to double","items":[{"label":"8% a year","value":9},{"label":"6% a year","value":12},{"label":"3% a year","value":24}]}),
  L("Exact formula at 8%: 9.006 years. The rule says 9. Off by about two days.",
    "How close is it? The exact formula gives nine point zero zero six years at eight percent. The rule says nine. Off by about two days.",
    {"type":"compare","left":{"label":"Rule of 72","value":"9 years"},"right":{"label":"Exact formula","value":"9.006 years"}}),
  L("It works best between 5% and 10%. Far outside that range, it drifts.",
    "It works best between five and ten percent. Far outside that range, it drifts.",
    {"type":"text","big":"5–10%","small":"where the rule is most accurate"}),
  L("Flip it: a cost rising 4% a year doubles in 18 years.",
    "Flip it around: a cost that rises four percent a year doubles in eighteen years.",
    {"type":"counter","label":"Years for a cost to double at 4%","from":0,"to":18,"unit":"years","format":"int"}),
  L("72: the fastest math for money that grows. Education, not advice.",
    "Seventy-two: the fastest math for money that grows. Education, not advice. Follow for more money math.",
    {"type":"text","big":"72 ÷ rate","small":"Education, not advice. Follow for more money math."}),
 ],
 "title": "The Rule of 72: When Your Money Doubles, in One Division",
 "description": "Divide 72 by a yearly return and you get roughly how many years it takes money to double: 9 years at 8%, 12 at 6%, 24 at 3%. The exact formula gives 9.006 years at 8%, so the shortcut is off by about two days. Education, not advice.\nSources: Investor.gov (SEC) glossary, Bankrate, Corporate Finance Institute, Kiplinger, Investing.com Academy.",
 "hashtags": ["#RuleOf72","#CompoundInterest","#MoneyMath","#FinancialLiteracy","#Shorts"],
 "sources": [
  {"claim":"Rule of 72: years to double = 72 / annual rate of return; a rule of thumb for compound growth","url":"https://www.investor.gov/introduction-investing/investing-basics/glossary/rule-72 ; https://www.bankrate.com/investing/what-is-the-rule-of-72/ ; https://corporatefinanceinstitute.com/resources/wealth-management/rule-of-72-double-investment/","estado":"CORROBORADO"},
  {"claim":"At 8% the rule gives 9 years; exact doubling time is 9.006 years (ln 2 / ln 1.08)","url":"https://daytrading.com/rule-of-72 ; https://www.bankrate.com/investing/what-is-the-rule-of-72/","estado":"CORROBORADO"},
  {"claim":"At 6% the rule gives 12 years; exact is about 11.9 years","url":"https://www.investing.com/academy/analysis/rule-of-72 ; https://daytrading.com/rule-of-72","estado":"CORROBORADO"},
  {"claim":"The rule is most accurate in roughly the 5% to 10% range; error grows at very low or very high rates","url":"https://www.bankrate.com/investing/what-is-the-rule-of-72/ ; https://kiplinger.com/investing/what-is-the-rule-of-72","estado":"CORROBORADO"},
  {"claim":"At 3% it gives 24 years; at 4% it gives 18 years (direct arithmetic from the rule)","url":"https://www.investor.gov/introduction-investing/investing-basics/glossary/rule-72","estado":"CORROBORADO (aritmetica de la regla)"},
 ],
})

# ---------------- 3. Burj Khalifa ----------------
videos.append({
 "slug": "burj-khalifa-y-shape-wind",
 "niche": "engineering",
 "voice": "af_heart",
 "accent": [241, 196, 15],
 "hook": "The tallest building on Earth is Y-shaped to beat the wind.",
 "lines": [
  L("The tallest building on Earth is Y-shaped to beat the wind.",
    "The tallest building on Earth is Y-shaped to beat the wind.",
    {"type":"text","big":"828 m","small":"Burj Khalifa: a Y shape built to confuse the wind"}),
  L("828 meters tall. Up there, the enemy isn't gravity. It's wind.",
    "Eight hundred twenty-eight meters tall. Up there, the real enemy isn't gravity. It's wind.",
    {"type":"counter","label":"Height","from":0,"to":828,"unit":"m","format":"int"}),
  L("Wind peels off a tower in swirls: left, right, left, right. Vortex shedding.",
    "Wind hitting a tower peels off in swirls: left, right, left, right. Engineers call it vortex shedding.",
    {"type":"flow","steps":["Wind hits the tower","Swirl peels off left","Swirl peels off right","Push, pull, push, pull"]}),
  L("If the swirls match the tower's own rhythm, it sways harder. Resonance.",
    "If those swirls match the tower's own rhythm, it sways harder and harder. That's resonance.",
    {"type":"text","big":"Resonance","small":"wind rhythm = tower rhythm = bigger sway"}),
  L("Step one: a Y-shaped plan. Three wings braced against a central core.",
    "So engineers broke the rhythm. Step one: a Y-shaped plan, three wings braced against a central core.",
    {"type":"text","big":"Y","small":"three wings, one hexagonal core"}),
  L("Step two: setbacks. The wings step back as the tower rises, in a spiral.",
    "Step two: setbacks. As the tower rises, the wings step back, spiraling upward.",
    {"type":"iso","blocks":8,"label":"setbacks spiraling up the tower"}),
  L("Each step changes the width. Swirls form at different rhythms at different heights. They never line up.",
    "Each step changes the width, so the swirls form at different rhythms at different heights. They never line up.",
    {"type":"stack","count":8,"label":"each tier a different width, a different rhythm"}),
  L("Tested in a wind tunnel again and again, moving the setbacks until the forces dropped.",
    "The shape was tested in a wind tunnel again and again, moving the setbacks until the forces dropped.",
    {"type":"flow","steps":["Scale model","Wind tunnel","Measure forces","Adjust setbacks","Repeat"]}),
  L("The core takes the twisting. The wings take the shear. A buttressed core.",
    "The core takes the twisting. The wings take the shear. They call it a buttressed core.",
    {"type":"compare","left":{"label":"Hexagonal core","value":"takes the twist"},"right":{"label":"Three wings","value":"take the shear"}}),
  L("330,000 m³ of concrete, shaped to confuse the wind.",
    "Three hundred thirty thousand cubic meters of concrete, shaped to confuse the wind. Follow for more building science.",
    {"type":"counter","label":"Concrete poured","from":0,"to":330000,"unit":"m³","format":"int"}),
 ],
 "title": "Why the Burj Khalifa Is Shaped Like a Y (It Confuses the Wind)",
 "description": "At 828 m, the Burj Khalifa's biggest enemy is wind. Its Y-shaped plan and spiraling setbacks change the tower's width at every tier, so wind vortices shed at different rhythms and never sync up into a resonant sway. The three wings brace a hexagonal core: the buttressed core system.\nSources: Burj Khalifa official site (structures), SOM (William F. Baker on form and structure), RWDI wind engineering project page, Architectural Record, Emaar.",
 "hashtags": ["#BurjKhalifa","#Engineering","#Skyscraper","#Architecture","#Shorts"],
 "sources": [
  {"claim":"Height 828 m; about 330,000 m3 of concrete used","url":"https://www.burjkhalifa.ae/the-tower/structures/ ; https://www.emaar.com/en/other-emaar-businesses/burj-khalifa","estado":"CORROBORADO (fuentes oficiales)"},
  {"claim":"Y-shaped plan adopted specifically to confuse the wind; three wings around a hexagonal core (buttressed core); core resists torsion, wings resist shear","url":"https://rwdi.com/en_ca/projects/burj-khalifa ; https://www.burjkhalifa.ae/the-tower/structures/ ; https://www.som.com/news/william-f-baker-the-innovative-form-and-structure-of-burj-khalifa/","estado":"CORROBORADO"},
  {"claim":"Setbacks in a spiraling pattern; changing their number and spacing reduced wind forces by making vortex shedding unsynchronized over the height; the setbacks were evened out to keep wind from organizing into vortices","url":"https://rwdi.com/en_ca/projects/burj-khalifa ; https://architecturalrecord.com/articles/11017-burj-khalifa ; https://www.som.com/projects/burj-khalifa/","estado":"CORROBORADO"},
  {"claim":"Shape refined through repeated wind tunnel testing (high-frequency force balance, crosswind vortex shedding)","url":"https://rwdi.com/en_ca/projects/burj-khalifa ; https://www.building.co.uk/news/burj-dubai-top-of-the-world/3123781.article","estado":"CORROBORADO"},
  {"claim":"Exactly 27 setbacks; wind tunnel tests in Guelph 2003-2005; setbacks every 10 floors with a full cycle every 30","url":"https://www.studiomatrx.org/guides/burj-khalifa ; https://www.som.com/news/william-f-baker-the-innovative-form-and-structure-of-burj-khalifa/","estado":"SIN VERIFICAR (fuentes debiles o unicas, no entra al guion)"},
 ],
})

# ---------------- 4. Cloud weight ----------------
videos.append({
 "slug": "how-much-a-cloud-weighs",
 "niche": "science",
 "voice": "am_michael",
 "accent": [255, 122, 89],
 "hook": "A fluffy summer cloud weighs over a million pounds. Here's the math.",
 "lines": [
  L("A fluffy summer cloud weighs over a million pounds. Here's the math.",
    "A fluffy summer cloud weighs over a million pounds. Here's the math.",
    {"type":"text","big":"1.1 million lb","small":"the weight of one ordinary cumulus cloud"}),
  L("Take a cumulus cloud, the cotton-ball kind. About 1 km wide, long and tall.",
    "Take a cumulus cloud, the cotton-ball kind. A typical one is about a kilometer wide, long, and tall.",
    {"type":"iso","blocks":8,"label":"1 km wide × 1 km long × 1 km tall"}),
  L("That's 1,000,000,000 cubic meters of cloud.",
    "That's one billion cubic meters of cloud.",
    {"type":"counter","label":"Cloud volume","from":0,"to":1000000000,"unit":"m³","format":"int"}),
  L("Each cubic meter holds about 0.5 g of liquid water. A few drops.",
    "Each cubic meter holds about half a gram of liquid water. A few drops.",
    {"type":"counter","label":"Water per cubic meter","from":0,"to":0.5,"unit":"g","format":"float1"}),
  L("0.5 g × 1 billion = 500,000 kg. 500 metric tons. About 1.1 million pounds.",
    "Half a gram times a billion: five hundred thousand kilograms. Five hundred metric tons. About one point one million pounds.",
    {"type":"flow","steps":["0.5 g/m³","× 1 billion m³","= 500,000 kg","≈ 1.1 million lb"]}),
  L("Why doesn't it fall? The weight is spread into countless droplets, each a few hundredths of a millimeter across.",
    "So why doesn't it fall? Because that weight is spread into countless droplets, each a few hundredths of a millimeter across.",
    {"type":"stack","count":12,"label":"spread into countless tiny droplets"}),
  L("A droplet that small falls about 1 cm per second.",
    "A droplet that small falls about one centimeter per second.",
    {"type":"text","big":"1 cm/s","small":"how fast a cloud droplet falls"}),
  L("Warm air rises through the cloud at centimeters to meters per second. The updraft wins.",
    "Meanwhile, warm air rises through the cloud at centimeters to meters per second. The updraft wins.",
    {"type":"bars","unit":"cm/s","items":[{"label":"Droplet falls","value":1},{"label":"Air rises (up to)","value":100}]}),
  L("Moist cloud air is lighter than the dry air around it. The whole thing floats, like oil on water.",
    "And the moist air inside a cloud is lighter than the dry air around it, so the whole thing floats, like oil on water.",
    {"type":"compare","left":{"label":"Moist cloud air","value":"lighter"},"right":{"label":"Dry air around it","value":"heavier"}}),
  L("A million pounds of water, carried by gentle rising air.",
    "A million pounds of water, carried by gentle rising air. Follow for more science facts.",
    {"type":"text","big":"1.1 million lb, floating","small":"Follow for more science facts"}),
 ],
 "title": "A Cloud Weighs 1.1 Million Pounds. Here's Why It Floats",
 "description": "A typical cumulus cloud is about 1 km on each side: one billion cubic meters holding roughly 0.5 g of liquid water each. That adds up to about 500,000 kg, or 1.1 million pounds. It stays up because the droplets are tiny and fall only about a centimeter per second, slower than the air rising through the cloud, and because moist cloud air is less dense than the dry air around it.\nSources: USGS Water Science School, Stull, Practical Meteorology (LibreTexts), Live Science, ScienceAlert, Britannica.",
 "hashtags": ["#Clouds","#Science","#Weather","#DidYouKnow","#Shorts"],
 "sources": [
  {"claim":"A typical cumulus is about 1 km x 1 km x 1 km (one billion cubic meters) with about 0.5 g of liquid water per cubic meter; total about 500,000 kg or 1.1 million pounds","url":"https://www.usgs.gov/water-science-school/science/how-much-does-a-cloud-weigh ; https://www.sciencealert.com/this-is-how-much-a-cloud-weighs ; https://livescience.com/how-much-does-a-cloud-weigh","estado":"CORROBORADO (USGS oficial + dos medios)"},
  {"claim":"Cloud droplets of roughly 10-20 micrometers fall about 1 cm/s; an updraft of about 1.2 cm/s holds a 10-micrometer-radius droplet aloft","url":"https://geo.libretexts.org/Bookshelves/Meteorology_and_Climate_Science/Practical_Meteorology_(Stull)/07%3A_Precipitation_Processes/7.06%3A_Collision_and_Collection ; https://livescience.com/planet-earth/why-do-clouds-float","estado":"CORROBORADO"},
  {"claim":"Updrafts inside clouds run from centimeters to meters per second, faster than droplet fall speed, so droplets are carried up","url":"https://geo.libretexts.org/Bookshelves/Meteorology_and_Climate_Science/Practical_Meteorology_(Stull)/07%3A_Precipitation_Processes/7.06%3A_Collision_and_Collection ; https://livescience.com/planet-earth/why-do-clouds-float","estado":"CORROBORADO"},
  {"claim":"Moist air in clouds is less dense than the surrounding dry air, so clouds float like oil on water","url":"https://www.usgs.gov/water-science-school/science/how-much-does-a-cloud-weigh ; https://www.britannica.com/video/240883/How-Much-Does-a-Cloud-Weigh","estado":"CORROBORADO"},
  {"claim":"A cumulonimbus holds about six times the water of a cumulus; the cloud weighs about 100 elephants","url":"https://www.mentalfloss.com/article/49786/how-much-does-cloud-weigh","estado":"SIN VERIFICAR (una sola fuente en la busqueda, no entra al guion)"},
 ],
})

# ---------------- 5. GPS and Einstein ----------------
videos.append({
 "slug": "gps-needs-einstein",
 "niche": "technology",
 "voice": "af_bella",
 "accent": [155, 89, 182],
 "hook": "Without Einstein, your GPS would be six miles off by tomorrow.",
 "lines": [
  L("Without Einstein, your GPS would be 6 miles off by tomorrow.",
    "Without Einstein, your GPS would be six miles off by tomorrow.",
    {"type":"text","big":"10 km / day","small":"GPS drift without Einstein's corrections. About 6 miles."}),
  L("GPS satellites orbit about 20,200 km up, circling Earth twice a day.",
    "GPS satellites orbit about twenty thousand two hundred kilometers up, circling Earth twice a day.",
    {"type":"counter","label":"Orbit altitude","from":0,"to":20200,"unit":"km","format":"int"}),
  L("Each carries an atomic clock. Your phone times their signals: light moves 30 cm per nanosecond.",
    "Each one carries an atomic clock. Your phone finds you by timing their signals: light moves thirty centimeters per nanosecond.",
    {"type":"text","big":"1 ns = 30 cm","small":"every timing error becomes a position error"}),
  L("Problem one: the satellites move fast. Moving clocks tick slower: about 7 µs a day.",
    "Problem one: the satellites move fast. Special relativity says moving clocks tick slower, about seven microseconds a day.",
    {"type":"compare","left":{"label":"Clock on the ground","value":"normal"},"right":{"label":"Moving satellite clock","value":"−7 µs/day"}}),
  L("Problem two: they're far from Earth's gravity. Clocks up there tick faster: about 45 µs a day.",
    "Problem two: they sit far from Earth's gravity. General relativity says clocks up there tick faster, about forty-five microseconds a day.",
    {"type":"counter","label":"Weaker gravity: clock gains","from":0,"to":45,"unit":"µs/day","format":"int"}),
  L("Net result: satellite clocks run 38 µs fast, every single day.",
    "Net result: the satellite clocks run thirty-eight microseconds fast, every single day.",
    {"type":"bars","unit":"µs/day","items":[{"label":"Gravity (+)","value":45},{"label":"Speed (−)","value":7},{"label":"Net (+)","value":38}]}),
  L("At the speed of light, 38 µs is roughly 10 km of position error. And it piles up daily.",
    "That sounds like nothing. At the speed of light, it's roughly ten kilometers of position error. And it piles up daily.",
    {"type":"flow","steps":["38 µs/day","× speed of light","≈ 10 km of error","grows every day"]}),
  L("So before launch, each clock is tuned a hair slow: under half a part per billion. From orbit, it ticks exactly right.",
    "So before launch, engineers tune each clock a hair slow, less than half a part per billion. From orbit, it ticks exactly right.",
    {"type":"compare","left":{"label":"Nominal clock","value":"10.23 MHz"},"right":{"label":"Set before launch","value":"10.22999999543 MHz"}}),
  L("Einstein's century-old math is running inside your phone right now.",
    "Einstein's century-old math is running inside your phone right now. Follow for more physics facts.",
    {"type":"timeline","events":[{"year":"1905","label":"Special relativity"},{"year":"1915","label":"General relativity"},{"year":"Today","label":"Inside every GPS fix"}]}),
 ],
 "title": "Without Einstein, GPS Would Drift 6 Miles a Day",
 "description": "GPS satellites orbit about 20,200 km up. Their speed slows their clocks by about 7 microseconds a day (special relativity) while weaker gravity speeds them up by about 45 (general relativity): a net gain of 38 microseconds a day, which at the speed of light is roughly 10 km of error. So each clock is set slightly slow before launch: 10.22999999543 MHz instead of 10.23 MHz.\nSources: GPS.gov (Space Segment), Ohio State University (Pogge, Real-World Relativity), Ashby, Living Reviews in Relativity 2003, GPS World, Penn State GEOG 862, NASA GR centennial brochure.",
 "hashtags": ["#GPS","#Einstein","#Relativity","#Physics","#Shorts"],
 "sources": [
  {"claim":"GPS satellites fly in medium Earth orbit at about 20,200 km altitude and circle Earth twice a day","url":"https://www.gps.gov/systems/gps/space ; https://gssc.esa.int/navipedia/index.php/GPS_Space_Segment","estado":"CORROBORADO (gps.gov oficial)"},
  {"claim":"Special relativity slows satellite clocks by about 7 microseconds/day; general relativity speeds them up by about 45; net about 38 microseconds/day fast","url":"https://www.astronomy.ohio-state.edu/pogge.1/Ast162/Unit5/gps.html ; https://www.gpsworld.com/inside-the-box-gps-and-relativity/ ; https://emis.dsd.sztaki.hu/journals/LRG/Articles/lrr-2003-1/articlese5.html","estado":"CORROBORADO"},
  {"claim":"Ignoring the 38 microseconds/day drift would produce a position error of about 10 km per day, accumulating","url":"https://www.astronomy.ohio-state.edu/pogge.1/Ast162/Unit5/gps.html ; https://assets.science.nasa.gov/content/dam/science/astro/programs/physics-of-the-cosmos/documents/brochures-factsheets/jan-2015-aas/GR_Centennial_Brochure-Final.pdf ; https://www.gpsworld.com/gps-takes-into-account-mysterious-black-hole-time-warps/","estado":"CORROBORADO"},
  {"claim":"Satellite clocks are set before launch to 10.22999999543 MHz instead of 10.23 MHz (fractional offset 4.4647e-10, under half a part per billion)","url":"https://courses.ems.psu.edu/geog862/node/1714 ; https://emis.dsd.sztaki.hu/journals/LRG/Articles/lrr-2003-1/articlese5.html ; https://www.febo.com/pipermail/time-nuts/2010-September/050629.html","estado":"CORROBORADO"},
  {"claim":"Light travels about 30 cm in one nanosecond (c = 299,792 km/s)","url":"https://www.physicsforums.com/threads/how-does-gps-correct-for-time-dilation.801117/post-5032985","estado":"CORROBORADO (constante fisica, aritmetica directa)"},
  {"claim":"Orbital speed about 14,000 km/h; first GPS launch 1978; full operation 1995","url":"https://www.gps.gov/systems/gps/space","estado":"SIN VERIFICAR en esta busqueda (no entra al guion)"},
 ],
})

# checks
for v in videos:
    hook_words = len(v["hook"].split())
    n = len(v["lines"])
    words = sum(len(l["tts"].split()) for l in v["lines"])
    digits = [i for i,l in enumerate(v["lines"]) if re.search(r"\d", l["tts"])]
    assert 8 <= n <= 10, (v["slug"], n)
    assert 9 <= hook_words <= 12, (v["slug"], hook_words)
    assert not digits, (v["slug"], digits)
    assert len(v["title"]) <= 70, (v["slug"], len(v["title"]))
    assert len(v["hashtags"]) == 5
    print(f'{v["slug"]}: lines={n} hook_words={hook_words} tts_words={words} (~{words/2.6:.0f}s at 156 wpm) title_len={len(v["title"])}')
    with open(os.path.join(OUT, v["slug"] + ".json"), "w", encoding="utf-8") as f:
        json.dump(v, f, ensure_ascii=False, indent=2)

with open(os.path.join(OUT, "_todos.json"), "w", encoding="utf-8") as f:
    json.dump(videos, f, ensure_ascii=False, indent=2)
print("ok")
