"""Industries and kinds of companies offered in the form, countries, and the limits of a search.

Everything else shown to people is in web/lang/*.json. Kinds live here because the same words are
what Google is asked: Romanian in Romania, Hungarian in Hungary, English elsewhere.
"""

# id, (English, Romanian), kinds as (English, Romanian, Hungarian). The broadest kind comes first.
INDUSTRIES: list[tuple[str, tuple[str, str], list[tuple[str, str, str]]]] = [
    ("construction", ("Construction", "Construcții"), [
        ("Construction company", "Firmă de construcții", "Építőipari cég"),
        ("General contractor", "Antreprenor general construcții", "Generálkivitelező"),
        ("Civil engineering company", "Proiectare construcții", "Építőmérnöki iroda"),
        ("Architect", "Birou de arhitectură", "Építész"),
        ("Roofing contractor", "Acoperișuri", "Tetőfedő"),
        ("Steel structures", "Structuri metalice", "Acélszerkezet gyártás"),
        ("Electrician", "Instalații electrice", "Villanyszerelő"),
        ("Plumber", "Instalații sanitare", "Víz- és gázszerelő"),
        ("HVAC contractor", "Climatizare și ventilație", "Klímaszerelő"),
        ("Window and door supplier", "Uși și ferestre", "Nyílászáró"),
        ("Interior finishing", "Finisaje interioare", "Belsőépítészeti kivitelező"),
        ("Building materials", "Materiale de construcții", "Építőanyag kereskedés"),
    ]),
    ("logistics", ("Transport and logistics", "Transport și logistică"), [
        ("Logistics company", "Firmă de logistică", "Logisztikai cég"),
        ("Trucking company", "Transport marfă", "Fuvarozó"),
        ("International transport", "Transport internațional", "Nemzetközi fuvarozás"),
        ("Refrigerated transport", "Transport frigorific", "Hűtős fuvarozás"),
        ("Freight forwarder", "Casă de expediții", "Szállítmányozó"),
        ("Warehouse", "Depozitare", "Raktározás"),
        ("Courier", "Curierat", "Futárszolgálat"),
        ("Moving company", "Firmă de mutări", "Költöztető"),
        ("Customs broker", "Comisionar vamal", "Vámügynök"),
        ("Bus company", "Transport persoane", "Személyszállítás"),
    ]),
    ("manufacturing", ("Factories", "Fabrici și producție"), [
        ("Manufacturer", "Fabrică", "Gyár"),
        ("Metal fabricator", "Confecții metalice", "Fémmegmunkálás"),
        ("CNC machining", "Prelucrări CNC", "CNC megmunkálás"),
        ("Plastics manufacturer", "Injecție mase plastice", "Műanyag gyártás"),
        ("Furniture manufacturer", "Fabrică de mobilă", "Bútorgyár"),
        ("Wood processing", "Prelucrarea lemnului", "Fafeldolgozás"),
        ("Textile factory", "Fabrică de textile", "Textilgyár"),
        ("Packaging supplier", "Producător ambalaje", "Csomagolóanyag gyártó"),
        ("Electronics manufacturer", "Producător electronice", "Elektronikai gyártó"),
        ("Automotive parts manufacturer", "Componente auto", "Autóalkatrész gyártó"),
        ("Machine builder", "Utilaje industriale", "Gépgyártó"),
        ("Printing house", "Tipografie", "Nyomda"),
    ]),
    ("food", ("Food and farming", "Alimente și agricultură"), [
        ("Food manufacturer", "Producător alimentar", "Élelmiszergyártó"),
        ("Farm", "Fermă agricolă", "Mezőgazdasági cég"),
        ("Dairy", "Fabrică de lactate", "Tejüzem"),
        ("Meat processor", "Procesare carne", "Húsüzem"),
        ("Bakery", "Brutărie", "Pékség"),
        ("Winery", "Cramă", "Borászat"),
        ("Brewery", "Fabrică de bere", "Sörfőzde"),
        ("Grain trader", "Comerț cereale", "Gabonakereskedő"),
        ("Agricultural machinery", "Utilaje agricole", "Mezőgazdasági gépek"),
        ("Greenhouse", "Sere și solarii", "Üvegház, kertészet"),
    ]),
    ("wholesale", ("Wholesale and trade", "Comerț en-gros"), [
        ("Wholesaler", "Distribuitor en-gros", "Nagykereskedés"),
        ("Food wholesaler", "Distribuitor alimente", "Élelmiszer nagykereskedés"),
        ("Import export company", "Import export", "Import export cég"),
        ("Industrial supplier", "Echipamente industriale", "Ipari beszállító"),
        ("Electrical supplier", "Materiale electrice", "Villamossági nagykereskedés"),
        ("Office supplies", "Papetărie și birotică", "Irodaszer"),
        ("Medical supplier", "Echipamente medicale", "Orvosi eszközök"),
        ("Workwear supplier", "Echipamente de protecție", "Munkaruha"),
    ]),
    ("energy", ("Energy and environment", "Energie și mediu"), [
        ("Solar energy company", "Panouri fotovoltaice", "Napelem telepítő"),
        ("Energy company", "Companie de energie", "Energetikai cég"),
        ("Electrical engineering", "Proiectare instalații electrice", "Villamos tervezés"),
        ("Waste management", "Gestionare deșeuri", "Hulladékkezelés"),
        ("Recycling center", "Centru de reciclare", "Újrahasznosító"),
        ("Water treatment", "Tratarea apei", "Vízkezelés"),
        ("Environmental consultant", "Consultanță de mediu", "Környezetvédelmi tanácsadó"),
        ("EV charging", "Stații de încărcare", "Elektromos töltő"),
    ]),
    ("business", ("Business services", "Servicii pentru firme"), [
        ("Accountant", "Contabilitate", "Könyvelő"),
        ("Lawyer", "Cabinet de avocatură", "Ügyvéd"),
        ("Business consultant", "Consultanță în afaceri", "Üzleti tanácsadó"),
        ("Employment agency", "Agenție de recrutare", "Munkaerő-közvetítő"),
        ("Cleaning service", "Firmă de curățenie", "Takarítócég"),
        ("Security company", "Firmă de pază", "Biztonsági cég"),
        ("Translation agency", "Birou de traduceri", "Fordítóiroda"),
        ("Insurance agency", "Broker de asigurări", "Biztosítási ügynök"),
        ("Real estate agency", "Agenție imobiliară", "Ingatlaniroda"),
        ("Event planner", "Organizator de evenimente", "Rendezvényszervező"),
    ]),
    ("it", ("IT and marketing", "IT și marketing"), [
        ("Software company", "Firmă de software", "Szoftverfejlesztő cég"),
        ("IT company", "Servicii IT", "Informatikai cég"),
        ("Web agency", "Agenție web", "Webfejlesztő"),
        ("Marketing agency", "Agenție de marketing", "Marketingügynökség"),
        ("Advertising agency", "Agenție de publicitate", "Reklámügynökség"),
        ("Photographer", "Fotograf", "Fotós"),
        ("Video production", "Producție video", "Videógyártás"),
        ("Computer store", "Magazin de calculatoare", "Számítástechnikai bolt"),
    ]),
    ("cars", ("Cars and machines", "Auto și utilaje"), [
        ("Car repair", "Service auto", "Autószerelő"),
        ("Truck repair", "Service camioane", "Kamionszerviz"),
        ("Car dealer", "Dealer auto", "Autókereskedés"),
        ("Auto parts store", "Piese auto", "Autóalkatrész"),
        ("Tire shop", "Vulcanizare", "Gumiszerviz"),
        ("Car rental", "Închirieri auto", "Autókölcsönző"),
        ("Equipment rental", "Închirieri utilaje", "Gépkölcsönző"),
        ("Auto body shop", "Tinichigerie auto", "Karosszérialakatos"),
    ]),
    ("hospitality", ("Hotels and restaurants", "Hoteluri și restaurante"), [
        ("Hotel", "Hotel", "Szálloda"),
        ("Guest house", "Pensiune", "Panzió"),
        ("Restaurant", "Restaurant", "Étterem"),
        ("Cafe", "Cafenea", "Kávézó"),
        ("Pizza restaurant", "Pizzerie", "Pizzéria"),
        ("Catering company", "Firmă de catering", "Catering"),
        ("Event venue", "Sală de evenimente", "Rendezvényhelyszín"),
        ("Travel agency", "Agenție de turism", "Utazási iroda"),
    ]),
    ("beauty", ("Beauty and sport", "Frumusețe și sport"), [
        ("Beauty salon", "Salon de înfrumusețare", "Kozmetika"),
        ("Nail salon", "Salon de manichiură", "Manikűr, körömszalon"),
        ("Hair salon", "Salon de coafură", "Fodrászat"),
        ("Barber shop", "Frizerie", "Borbély"),
        ("Spa", "Centru spa", "Wellness és spa"),
        ("Massage therapist", "Salon de masaj", "Masszázs"),
        ("Gym", "Sală de fitness", "Edzőterem"),
        ("Tattoo studio", "Salon de tatuaje", "Tetoválószalon"),
    ]),
    ("health", ("Health", "Sănătate"), [
        ("Medical clinic", "Clinică medicală", "Magánorvosi rendelő"),
        ("Dentist", "Clinică stomatologică", "Fogorvos"),
        ("Pharmacy", "Farmacie", "Gyógyszertár"),
        ("Medical laboratory", "Laborator de analize", "Orvosi labor"),
        ("Physiotherapist", "Kinetoterapie", "Gyógytorna"),
        ("Optician", "Optică medicală", "Optika"),
        ("Veterinarian", "Cabinet veterinar", "Állatorvos"),
        ("Nursing home", "Cămin de bătrâni", "Idősek otthona"),
    ]),
]

_TERMS = {en: {"RO": ro, "MD": ro, "HU": hu} for _, _, kinds in INDUSTRIES for en, ro, hu in kinds}


def search_term(what: str, country: str) -> str:
    """A listed kind (stored by its English name) in the language of the country; free text as is."""
    return _TERMS.get(what, {}).get(country, what)


# Whole countries that can be searched, in the order they are offered. The English name is only
# used to look up the border; the page shows them in its own language.
COUNTRIES = {
    "RO": "Romania", "HU": "Hungary", "MD": "Moldova", "BG": "Bulgaria", "RS": "Serbia", "UA": "Ukraine",
    "AT": "Austria", "DE": "Germany", "IT": "Italy", "SK": "Slovakia", "CZ": "Czechia", "PL": "Poland",
    "SI": "Slovenia", "HR": "Croatia", "GR": "Greece", "CH": "Switzerland", "FR": "France", "ES": "Spain",
    "PT": "Portugal", "BE": "Belgium", "NL": "Netherlands", "LU": "Luxembourg", "GB": "United Kingdom",
    "IE": "Ireland", "DK": "Denmark", "SE": "Sweden", "NO": "Norway", "FI": "Finland", "EE": "Estonia",
    "LV": "Latvia", "LT": "Lithuania", "TR": "Turkey",
}

SIZES = {"any": (0, None), "small": (0, 30), "medium": (30, 200), "large": (200, None)}
# How many companies to find -> most Google Places requests one search may spend.
TARGETS = {25: 12, 50: 20, 100: 40, 200: 80}

STATUSES = ["new", "liked", "contacted", "dropped"]
LANGUAGES = ["en", "ro"]
