# Bizly

**New customers and the figures of your own business, in one place.**

Bizly is a web app for small businesses, in English and Romanian. It has three parts:

- **B2B companies**: say what kind of companies you are looking for and where, and get a list with contacts, a map and an Excel download.
- **B2C people**: say what you sell to people, and the AI describes three ideal customers, shows on a map where people like them live, and gives marketing advice.
- **My business**: the company's own figures in plain words (sales, costs, money in the bank, reports) and an assistant you can ask questions.

It runs in the browser, on your own computer, and works on phones too. After logging in, everybody sees only their own data.

![The login page](docs/screenshots/login.jpg)

<p align="center"><a href="Bizly_demo.mp4"><b>▶ Watch the 2-minute demo video</b></a></p>

## B2B: companies to work with

Type anything ("guesthouse", "steel structures", "freight") or pick an industry, then choose a county, a country or a circle on the map. Bizly finds the companies on Google, reads their websites and collects phone numbers, email addresses and what each one does. You can mark them as new, interesting, contacted or not for me, add notes, and download the list for Excel.

![Search form](docs/screenshots/b2b-form.jpg)

![Search results with the map](docs/screenshots/b2b-results.jpg)

## B2C: your ideal customers

Describe what you sell. The AI writes up three made-up but realistic customers: what they want, what holds them back, where to reach them and what advertising works on them. The map shows, county by county, how many people of that age and sex really live there (Eurostat data). The "Marketing advice" tab gives concrete next steps.

![Ideal customers and the map](docs/screenshots/b2c.jpg)

## My business: the figures and the assistant

Upload the company's Excel file (or look at the demo company first). The home page shows how healthy the business is, the four figures that matter and what you need to know right now. Every figure opens into a detail page, and the reports can be downloaded for the accountant.

![My business home page](docs/screenshots/finance-home.jpg)

| Numbers | Reports |
|---|---|
| ![Numbers](docs/screenshots/finance-numbers.jpg) | ![Reports](docs/screenshots/finance-reports.jpg) |

The assistant answers questions about the business with the figures and where they come from. It only sees totals, with client and supplier names replaced by codes. How it is protected against prompt injection and misuse: [CHATBOT.md](CHATBOT.md).

![The assistant](docs/screenshots/assistant.jpg)

## On a phone

One thing at a time, with the three parts of the program at the bottom, within reach of the thumb.

![Bizly on a phone](docs/screenshots/phones.png)

## Built with AI

Bizly was built with AI coding assistants (Claude Code, and Lovable for the finance part). What we asked them, step by step, and the prompts the app sends to Gemini: [PROMPTS.md](PROMPTS.md).

## Getting started

You need Windows, Python 3.11 or newer and SQL Server (Express is enough) with Windows Authentication.

1. Copy `.env.example` to `.env` and fill in the keys:
   - `GOOGLE_API_KEY`: a Google Cloud key with **Places API (New)** switched on.
   - `GEMINI_API_KEY`: for B2C and the assistant. Free, from Google AI Studio.
2. Run `start.bat`. The first time it creates `.venv` and installs `requirements.txt`; the database and its tables are created by the program.
3. Open <http://localhost:8420> and sign up.

### Two versions

| | | |
|---|---|---|
| `start.bat` | **demo**: with the demo company from the database | <http://localhost:8420> |
| `start_empty.bat` | **empty**: for a new client | <http://localhost:8430> |

The two can run at the same time, each with its own database (the empty one uses `Bizly_Schelet`, created at its first start).

**A new client:** copy the `clienti/schelet` folder (for example to `clienti/bakery`) and change its `client.json`:

| | |
|---|---|
| `name` | the name in the browser tab |
| `color` | instead of the yellow |
| `port`, `database` | different for every client |
| `parts` | which parts it gets: `b2b`, `b2c`, `firma` |
| `example` | whether it shows the demo company until it has its own data |

For its own logo, put a `logo.svg` (or `.png`) and an `icon.svg` in the folder. Start it with `start.bat bakery`.

## The database

SQL Server, the `Hackathon` database on `localhost`, with Windows Authentication (elsewhere: `DB_SERVER` and `DB_NAME` in `.env`). The program creates the tables from `database/tabele.sql`:

| | |
|---|---|
| `users` | users; only a hash of the password is stored (scrypt) |
| `sessions` | who is logged in |
| `searches` | who searched for what, and where |
| `leads` | the companies found: status, note, when they were looked at |
| `customer_profiles` | B2C: what somebody sells and the customers the AI described for it |
| `chat_messages` | the conversation with the assistant |
| `activity` | log: login, search, company viewed, status, note, download, delete, refused question |
| `user_activity` | the same with names, for browsing in SSMS (a view) |

Deleting a user from `users` deletes everything of theirs.

The accounting tables (what My business works from) follow the sheets of `date_demo_imm_ai_managerial.xlsx`; they are described in [database/README.md](database/README.md). For another computer `database/Hackathon_complet.sql` is enough. To load another Excel file:
`.venv\Scripts\python database\import_excel.py file.xlsx --user name`.

## How the company search works

1. It looks the companies up on Google Places in the chosen circle, county or country. If an area is full (60 results, Google's limit), it splits it into four smaller ones.
2. It opens each company's website and reads what they do and their social media pages.
3. It collects email addresses from the home page and the contact page, and respects what robots.txt forbids.

It uses at most 900 Google requests a month (`places_budget` in `raza/engine.py`); the count is kept in `data/places_usage.json`.

The map data comes from OpenFreeMap and the borders from OpenStreetMap, Eurostat and geoBoundaries; none of them needs a key.

## B2C details

Gemini writes up the three customers from one question (`raza/avatar.py`) and the marketing advice (`raza/advice.py`). How many people of a given age and sex live in a county is real data: Eurostat's 2025 figures (`web/population.json`; there are none for Ukraine, Moldova and the United Kingdom). Each user can ask 20 times a day. If Gemini is busy, the ready-made example still opens: `#/people/example`.

## My business details

A colleague's app, built in. It is a React page: the source is in `firma/`, the built version in `web/firma/`. Without an uploaded Excel file it shows the demo company from the database. After changing it: `cd firma`, `npm install`, `npm run build` (Node is not needed to run the program).

## Tests

```
.venv\Scripts\python -m unittest tests.test_guard
```

## Where things are

| | |
|---|---|
| `raza/server.py` | web server and API |
| `raza/db.py` | SQL Server |
| `raza/auth.py` | passwords and logging in |
| `raza/runner.py` | the course of one search |
| `raza/places.py` | Google Places |
| `raza/area.py` | circles, counties, countries |
| `raza/website.py` | what a company says about itself on its website |
| `raza/engine.py` | downloading pages, finding email addresses |
| `raza/catalog.py` | industries, kinds of companies, countries |
| `raza/avatar.py` | B2C: describing the customers with Gemini |
| `raza/finance.py` | My business: figures from the database and back |
| `raza/assistant.py`, `raza/guard.py`, `raza/prompts/` | the assistant, its protections and the master prompt |
| `raza/client.py` | which client this copy of the program is for (`clienti/`) |
| `raza/export.py` | Excel and CSV |
| `web/` | the interface; `web/lang/` holds the texts, `web/js/mapstyle.js` the look of the map |
| `web/regions/` | the counties you can click on the map, by country (Eurostat, geoBoundaries, OpenStreetMap) |
| `firma/` | the source of My business (React, TypeScript) |
| `database/` | the SQL scripts and the Excel import |
| `data/` | the Google counter and the downloaded borders (not in the repository) |
