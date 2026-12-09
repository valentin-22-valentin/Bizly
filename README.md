# Bizly

Egy program kisvállalkozásoknak, három részből:

- **B2B**: megadod, milyen cégeket keresel és hol, és kapsz egy listát elérhetőségekkel, térképpel, Excel-letöltéssel.
- **B2C**: megadod, mit árulsz magánszemélyeknek, és az AI leír három ideális vevőt, meg marketingtanácsot ad.
- **Firma mea**: a cég saját számai egyszerűen: eladás, költség, pénz a számlán, jelentések, és egy asszisztens, akitől kérdezni lehet.

Böngészőben fut, a saját gépeden, telefonra is méretezve. Angol és román felület. Bejelentkezés után mindenki csak a
saját adatait látja. A kódban a csomag neve `raza`.

## Indítás: a két változat

| | | |
|---|---|---|
| `inditas.bat` | **bemutató**: a számokat az adatbázisból veszi | <http://localhost:8420> |
| `inditas_schelet.bat` | **csontváz**: üres, új kliensnek | <http://localhost:8430> |

A kettő egyszerre is futhat, külön adatbázissal (a csontvázé a `Bizly_Schelet`, az első indításkor jön létre).

**Új kliens:** másold le a `clienti/schelet` mappát (például `clienti/pekseg`), és a `client.json`-ban írd át:

| | |
|---|---|
| `name` | a böngészőfül neve |
| `color` | a sárga helyett |
| `port`, `database` | minden kliensnek más |
| `parts` | melyik részeket kapja: `b2b`, `b2c`, `firma` |
| `example` | lássa-e a mintacéget, amíg nincs saját adata |

Saját logó: tegyél mellé egy `logo.svg`-t (vagy `.png`-t) és `icon.svg`-t. Indítás: `inditas.bat pekseg`.

A `.env` fájlban kell lennie egy `GOOGLE_API_KEY` sornak. A kulcshoz a Google Cloud Console-ban a
**Places API (New)** legyen bekapcsolva. A B2C-hez és az asszisztenshez kell még egy `GEMINI_API_KEY` sor (ingyenes: Google AI Studio).

## Adatbázis

SQL Server, a `localhost` `Hackathon` adatbázisa, Windows-bejelentkezéssel (máshol: `DB_SERVER` és `DB_NAME` a `.env`-ben).
Az adatbázist és a táblákat a program hozza létre a `database/tabele.sql` alapján:

| | |
|---|---|
| `users` | felhasználók; a jelszónak csak a lenyomata van meg (scrypt) |
| `sessions` | ki van bejelentkezve |
| `searches` | ki mit keresett és hol |
| `leads` | a talált cégek: állapot, jegyzet, mikor nézték meg |
| `customer_profiles` | B2C: ki mit árul, és az AI milyen vevőket írt le hozzá |
| `chat_messages` | az asszisztenssel folytatott beszélgetés |
| `activity` | napló: belépés, keresés, megnézett cég, állapot, jegyzet, letöltés, törlés, elutasított kérdés |
| `user_activity` | ugyanez névvel, SSMS-ben nézegetni (nézet) |

Egy felhasználó törlése a `users` táblából mindenét viszi.

A könyvelési táblák (ebből dolgozik a Firma mea) a `date_demo_imm_ai_managerial.xlsx` lapjait követik; leírásuk románul:
`database/CITESTE-MA.md`. Másik gépre elég a `database/Hackathon_complet.sql`. Újabb Excel betöltése:
`.venv\Scripts\python database\import_excel.py fajl.xlsx --user nev`.

## Hogyan dolgozik

1. A Google Places-ben megkeresi a cégeket a megadott körben, megyében vagy országban. Ha egy terület tele van
   (60 találat, ennyi a Google korlátja), négy kisebb részre bontja.
2. Megnyitja a cégek honlapját, és kiolvassa, mivel foglalkoznak, meg a közösségi oldalaikat.
3. Az e-mail-címet a honlapról és a kapcsolatoldalról gyűjti ki. A robots.txt tiltásait betartja.

Havonta legfeljebb 900 Google-lekérdezést használ el (`places_budget` a `raza/engine.py`-ban). Az állását a
`data/places_usage.json` őrzi. A régi `web_scraper` külön számol, de ugyanazt a kulcsot terheli.

A térkép adatai az OpenFreeMap-ről, a határok az OpenStreetMap-ről jönnek; ezekhez nem kell kulcs.

## B2C

A Gemini egy kérdésből három kitalált, de valószerű vevőt ír le: mit akar, mi tartja vissza, hol érhető el, milyen
reklám szól neki. A „Sfaturi de marketing” lapon tanácsot is ad (`raza/advice.py`). Hogy hány ilyen korú és nemű ember él egy megyében, az már valódi adat: az Eurostat 2025-ös
számai (`web/population.json`; Ukrajnára, Moldovára és az Egyesült Királyságra nincs). Felhasználónként naponta 20 kérdés.
Ha a Gemini épp túlterhelt, a kész példa akkor is megnyílik: `#/people/example`.

## Firma mea

A kolléga Lovable-programja, beépítve. React-oldal, a forrása a `firma/`, a kész változat a `web/firma/`. Ha nincs saját
feltöltött Excel, az adatbázisban lévő mintacéget mutatja. Átírás után: `cd firma`, `npm install`, `npm run build`
(a program futtatásához Node nem kell).

Az asszisztens védelme és a master prompt: `CHATBOT.md` (románul).

## Mi hol van

| | |
|---|---|
| `raza/server.py` | webszerver és API |
| `raza/db.py` | SQL Server |
| `raza/auth.py` | jelszavak, belépés |
| `raza/runner.py` | egy keresés menete |
| `raza/places.py` | Google Places |
| `raza/area.py` | körök, megyék, országok |
| `raza/website.py` | mit árul el magáról egy cég a honlapján |
| `raza/engine.py` | letöltés, e-mail-keresés (a régi scraperből) |
| `raza/catalog.py` | iparágak, cégtípusok, országok |
| `raza/avatar.py` | B2C: a vevők leírása a Geminivel |
| `raza/finance.py` | Firma mea: számok az adatbázisból és vissza |
| `raza/assistant.py`, `raza/guard.py`, `raza/prompts/` | az asszisztens, a védelme és a master prompt |
| `raza/client.py` | melyik kliens programja ez (`clienti/`) |
| `raza/export.py` | Excel és CSV |
| `web/` | a felület; `web/lang/` a szövegek, `web/js/mapstyle.js` a térkép kinézete |
| `web/regions/` | a térképen kattintható megyék, országonként (Eurostat, geoBoundaries, OpenStreetMap) |
| `data/` | a Google-számláló és a letöltött határok |
