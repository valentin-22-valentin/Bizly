-- All the tables of the app. Can be run any number of times: it only creates what is missing.
-- The program runs it at every start (raza/db.py).

-- ============ Users and the company search ============

IF OBJECT_ID('dbo.users') IS NULL CREATE TABLE dbo.users (
  id INT IDENTITY PRIMARY KEY,
  username NVARCHAR(30) NOT NULL CONSTRAINT users_username UNIQUE,
  password_hash VARCHAR(200) NOT NULL,
  lang CHAR(2) NOT NULL,
  form NVARCHAR(MAX) NULL,            -- the search form as they left it (JSON)
  created DATETIME2(0) NOT NULL, last_login DATETIME2(0) NULL
);
GO

IF OBJECT_ID('dbo.sessions') IS NULL CREATE TABLE dbo.sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id INT NOT NULL REFERENCES dbo.users(id) ON DELETE CASCADE,
  created DATETIME2(0) NOT NULL, expires DATETIME2(0) NOT NULL
);
GO

IF OBJECT_ID('dbo.searches') IS NULL CREATE TABLE dbo.searches (
  id INT IDENTITY PRIMARY KEY,
  user_id INT NOT NULL REFERENCES dbo.users(id) ON DELETE CASCADE,
  what NVARCHAR(700) NOT NULL, place NVARCHAR(700) NOT NULL,   -- for people; the program reads params
  status VARCHAR(10) NOT NULL, message NVARCHAR(MAX) NOT NULL DEFAULT '',
  created DATETIME2(0) NOT NULL, finished DATETIME2(0) NULL,
  params NVARCHAR(MAX) NOT NULL, stats NVARCHAR(MAX) NOT NULL DEFAULT '{}',
  INDEX searches_user (user_id)
);
GO

IF OBJECT_ID('dbo.leads') IS NULL CREATE TABLE dbo.leads (
  id INT IDENTITY PRIMARY KEY,
  search_id INT NOT NULL REFERENCES dbo.searches(id) ON DELETE CASCADE,
  name AS JSON_VALUE(data, '$.name'), email AS JSON_VALUE(data, '$.emails[0]'),
  phone AS JSON_VALUE(data, '$.phone_intl'), website AS JSON_VALUE(data, '$.website'),
  status VARCHAR(10) NOT NULL DEFAULT 'new', note NVARCHAR(4000) NOT NULL DEFAULT '',
  viewed DATETIME2(0) NULL, created DATETIME2(0) NOT NULL,
  place_id VARCHAR(300) COLLATE Latin1_General_BIN2 NOT NULL,  -- Google's ids tell a from A
  data NVARCHAR(MAX) NOT NULL,
  CONSTRAINT leads_once UNIQUE (search_id, place_id)
);
GO

IF OBJECT_ID('dbo.activity') IS NULL CREATE TABLE dbo.activity (
  id INT IDENTITY PRIMARY KEY,
  user_id INT NOT NULL REFERENCES dbo.users(id) ON DELETE CASCADE,
  action VARCHAR(20) NOT NULL, detail NVARCHAR(1000) NOT NULL,
  search_id INT NULL, lead_id INT NULL,   -- no foreign keys: stays when the search is deleted
  at DATETIME2(0) NOT NULL,
  INDEX activity_user (user_id)
);
GO

IF COL_LENGTH('dbo.users', 'mode') IS NULL ALTER TABLE dbo.users ADD
  mode CHAR(3) NOT NULL CONSTRAINT users_mode DEFAULT 'b2b',   -- sells to companies (b2b) or to people (b2c)
  industry VARCHAR(30) NULL,
  people_form NVARCHAR(MAX) NULL;                              -- the B2C form as they left it (JSON)
GO

IF OBJECT_ID('dbo.customer_profiles') IS NULL CREATE TABLE dbo.customer_profiles (
  id INT IDENTITY PRIMARY KEY,
  user_id INT NOT NULL REFERENCES dbo.users(id) ON DELETE CASCADE,
  what NVARCHAR(400) NOT NULL, place NVARCHAR(700) NOT NULL, customers NVARCHAR(200) NOT NULL,   -- for people
  created DATETIME2(0) NOT NULL, model VARCHAR(60) NOT NULL,
  params NVARCHAR(MAX) NOT NULL, avatars NVARCHAR(MAX) NOT NULL,                                 -- for the program (JSON)
  INDEX profiles_user (user_id)
);
GO

IF COL_LENGTH('dbo.customer_profiles', 'advice') IS NULL ALTER TABLE dbo.customer_profiles ADD
  advice NVARCHAR(MAX) NULL;                                   -- marketing advice (JSON)
GO

-- Everything in order, with names instead of numbers.
CREATE OR ALTER VIEW dbo.user_activity AS
SELECT a.id, u.username, a.action, a.detail, a.at FROM dbo.activity a JOIN dbo.users u ON u.id = a.user_id
GO

-- ============ Accounting: the same sheets and columns as in the Excel file ============

IF OBJECT_ID('dbo.companii') IS NULL CREATE TABLE dbo.companii (
  id INT IDENTITY PRIMARY KEY,
  user_id INT NULL REFERENCES dbo.users(id) ON DELETE CASCADE,   -- whose it is; NULL = the demo company, everybody sees it
  denumire NVARCHAR(200) NOT NULL,
  moneda CHAR(3) NOT NULL DEFAULT 'RON', cota_tva DECIMAL(5,2) NULL,
  perioada_start DATE NULL, perioada_sfarsit DATE NULL,
  detalii NVARCHAR(MAX) NULL,                                    -- the Citeste-ma sheet (JSON)
  creat DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID('dbo.plan_conturi') IS NULL CREATE TABLE dbo.plan_conturi (
  cont VARCHAR(10) PRIMARY KEY,                                  -- text: 371, 4111, 5121
  denumire NVARCHAR(200) NOT NULL,
  clasa AS LEFT(cont, 1)                                         -- 6 = costs, 7 = revenue
);
GO

IF OBJECT_ID('dbo.jurnal_contabil') IS NULL CREATE TABLE dbo.jurnal_contabil (
  id INT IDENTITY PRIMARY KEY,
  companie_id INT NOT NULL REFERENCES dbo.companii(id) ON DELETE CASCADE,
  nr_nota INT NOT NULL,                                          -- one entry = one Debit line + one Credit line
  data DATE NOT NULL,
  luna AS CONVERT(CHAR(7), data, 126),                           -- 2025-01
  tip_document NVARCHAR(50) NOT NULL, explicatie NVARCHAR(250) NOT NULL, partener NVARCHAR(150) NULL,
  cont VARCHAR(10) NOT NULL REFERENCES dbo.plan_conturi(cont),
  suma DECIMAL(18,2) NOT NULL,
  tip_rulaj VARCHAR(6) NOT NULL CHECK (tip_rulaj IN ('Debit', 'Credit')),
  INDEX jurnal_companie (companie_id, data)
);
GO

IF OBJECT_ID('dbo.balanta_conturi') IS NULL CREATE TABLE dbo.balanta_conturi (
  companie_id INT NOT NULL REFERENCES dbo.companii(id) ON DELETE CASCADE,
  an SMALLINT NOT NULL,
  cont VARCHAR(10) NOT NULL REFERENCES dbo.plan_conturi(cont),
  rulaj_debitor DECIMAL(18,2) NOT NULL, rulaj_creditor DECIMAL(18,2) NOT NULL,
  sold_final_debitor DECIMAL(18,2) NOT NULL, sold_final_creditor DECIMAL(18,2) NOT NULL,
  PRIMARY KEY (companie_id, an, cont)
);
GO

IF OBJECT_ID('dbo.cont_profit_pierdere') IS NULL CREATE TABLE dbo.cont_profit_pierdere (
  companie_id INT NOT NULL REFERENCES dbo.companii(id) ON DELETE CASCADE,
  luna CHAR(7) NOT NULL CHECK (luna LIKE '[0-9][0-9][0-9][0-9]-[01][0-9]'),
  venituri_707 DECIMAL(18,2) NOT NULL, cost_marfuri_607 DECIMAL(18,2) NOT NULL, marja_bruta DECIMAL(18,2) NOT NULL,
  chirii_612 DECIMAL(18,2) NOT NULL, utilitati_605 DECIMAL(18,2) NOT NULL, salarii_641 DECIMAL(18,2) NOT NULL,
  contributii_6458 DECIMAL(18,2) NOT NULL, marketing_623 DECIMAL(18,2) NOT NULL, alte_servicii_628 DECIMAL(18,2) NOT NULL,
  amortizare_6811 DECIMAL(18,2) NOT NULL, comisioane_627 DECIMAL(18,2) NOT NULL,
  rezultat_operational DECIMAL(18,2) NOT NULL,
  PRIMARY KEY (companie_id, luna)
);
GO

IF OBJECT_ID('dbo.cash_flow') IS NULL CREATE TABLE dbo.cash_flow (
  companie_id INT NOT NULL REFERENCES dbo.companii(id) ON DELETE CASCADE,
  luna CHAR(7) NOT NULL CHECK (luna LIKE '[0-9][0-9][0-9][0-9]-[01][0-9]'),
  incasari_clienti DECIMAL(18,2) NOT NULL, plati_furnizori DECIMAL(18,2) NOT NULL, plati_salarii_nete DECIMAL(18,2) NOT NULL,
  plati_taxe_contributii DECIMAL(18,2) NOT NULL, alte_plati_credit_banca DECIMAL(18,2) NOT NULL,
  flux_net DECIMAL(18,2) NOT NULL, numerar_final DECIMAL(18,2) NOT NULL,
  PRIMARY KEY (companie_id, luna)
);
GO

IF OBJECT_ID('dbo.bilant_simplificat') IS NULL CREATE TABLE dbo.bilant_simplificat (
  companie_id INT NOT NULL REFERENCES dbo.companii(id) ON DELETE CASCADE,
  an SMALLINT NOT NULL,
  ordine SMALLINT NOT NULL,                                      -- row order in the Excel file
  pozitie NVARCHAR(150) NOT NULL, valoare DECIMAL(18,2) NOT NULL,
  PRIMARY KEY (companie_id, an, ordine)
);
GO

-- Files uploaded in the app (the My business page)
IF COL_LENGTH('dbo.companii', 'sursa') IS NULL ALTER TABLE dbo.companii ADD
  sursa NVARCHAR(200) NULL, importat DATETIME2(0) NULL,          -- file name, when it was uploaded
  rezultat_import NVARCHAR(MAX) NULL;                            -- which sheets were found (JSON)
GO
IF COL_LENGTH('dbo.cont_profit_pierdere', 'alte_cheltuieli') IS NULL ALTER TABLE dbo.cont_profit_pierdere ADD
  alte_cheltuieli NVARCHAR(MAX) NULL;                            -- costs without a column of their own (JSON)
GO
IF COL_LENGTH('dbo.cash_flow', 'alte_plati') IS NULL ALTER TABLE dbo.cash_flow ADD
  alte_plati NVARCHAR(MAX) NULL;                                 -- payments without a column of their own (JSON)
GO

-- The conversation with the assistant
IF OBJECT_ID('dbo.chat_messages') IS NULL CREATE TABLE dbo.chat_messages (
  id INT IDENTITY PRIMARY KEY,
  user_id INT NOT NULL REFERENCES dbo.users(id) ON DELETE CASCADE,
  role VARCHAR(10) NOT NULL CHECK (role IN ('user', 'assistant')),
  content NVARCHAR(MAX) NOT NULL, created DATETIME2(0) NOT NULL,
  INDEX chat_user (user_id)
);
GO

-- Views for charts and reports

CREATE OR ALTER VIEW dbo.v_jurnal AS
SELECT j.id, j.companie_id, j.nr_nota, j.data, j.luna, j.tip_document, j.explicatie, j.partener,
       j.cont, p.denumire AS denumire_cont, p.clasa, j.tip_rulaj, j.suma
FROM dbo.jurnal_contabil j JOIN dbo.plan_conturi p ON p.cont = j.cont;
GO

CREATE OR ALTER VIEW dbo.v_balanta AS
SELECT b.companie_id, b.an, b.cont, p.denumire, p.clasa, b.rulaj_debitor, b.rulaj_creditor, b.sold_final_debitor, b.sold_final_creditor
FROM dbo.balanta_conturi b JOIN dbo.plan_conturi p ON p.cont = b.cont;
GO

-- One line per month: revenue, costs, result, cash
CREATE OR ALTER VIEW dbo.v_indicatori_lunari AS
SELECT r.companie_id, r.luna, r.venituri_707 AS venituri, r.cost_marfuri_607 AS cost_marfuri, r.marja_bruta,
       CAST(100 * r.marja_bruta / NULLIF(r.venituri_707, 0) AS DECIMAL(9,2)) AS marja_bruta_procent,
       r.marja_bruta - r.rezultat_operational AS cheltuieli_operationale, r.rezultat_operational,
       c.incasari_clienti, c.flux_net, c.numerar_final
FROM dbo.cont_profit_pierdere r LEFT JOIN dbo.cash_flow c ON c.companie_id = r.companie_id AND c.luna = r.luna;
GO
