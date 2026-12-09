IF DB_ID('Hackathon') IS NULL CREATE DATABASE Hackathon;
GO
USE Hackathon;
GO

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

-- ============ Demo data from the Excel file ============

SET NOCOUNT ON; SET XACT_ABORT ON;
BEGIN TRANSACTION;
DECLARE @c INT = (SELECT id FROM dbo.companii WHERE denumire = N'SC EXEMPLU DISTRIBUTIE SRL' AND user_id IS NULL);
IF @c IS NULL
BEGIN
  INSERT INTO dbo.companii (denumire, moneda, cota_tva, perioada_start, perioada_sfarsit, detalii) VALUES (N'SC EXEMPLU DISTRIBUTIE SRL', N'RON', 19, '20250101', '20251231', N'{"Scop": "Date sintetice pentru testarea unui asistent AI managerial pentru IMM-uri.", "Companie": "SC EXEMPLU DISTRIBUTIE SRL – entitate complet fictiva.", "Perioada": "01.01.2025–31.12.2025.", "Moneda": "RON.", "TVA": "Cota de 19% folosita ca ipoteza didactica, nu ca recomandare fiscala.", "Conturi": "Conturi inspirate din planul de conturi romanesc; model simplificat.", "Jurnal": "Note contabile sintetice prezentate pe doua linii: debit si credit.", "Bilant": "Bilant orientativ de management; include o ajustare de echilibrare si NU este reconciliat integral cu jurnalul.", "P&L": "Raport lunar simplificat, calculat pe baza ipotezelor sintetice.", "Limitari": "Nu folositi pentru declaratii fiscale, raportari statutare, audit, creditare sau decizii reale.", "Validare": "Pentru utilizare reala, validati cu un contabil autorizat si reconciliati toate conturile, TVA, salariile si soldurile."}');
  SET @c = SCOPE_IDENTITY();
END

DELETE FROM dbo.jurnal_contabil WHERE companie_id = @c;

DELETE FROM dbo.balanta_conturi WHERE companie_id = @c;

DELETE FROM dbo.cont_profit_pierdere WHERE companie_id = @c;

DELETE FROM dbo.cash_flow WHERE companie_id = @c;

DELETE FROM dbo.bilant_simplificat WHERE companie_id = @c;

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '1012') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('1012', N'Capital subscris varsat');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '1061') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('1061', N'Rezerve legale');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '1171') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('1171', N'Rezultatul reportat');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '1621') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('1621', N'Credite bancare pe termen lung');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '2131') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('2131', N'Echipamente tehnologice');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '2813') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('2813', N'Amortizarea echipamentelor');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '371') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('371', N'Marfuri');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '401') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('401', N'Furnizori');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '4111') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('4111', N'Clienti');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '421') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('421', N'Personal - salarii datorate');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '431') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('431', N'Asigurari sociale');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '4426') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('4426', N'TVA deductibila');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '4427') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('4427', N'TVA colectata');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '5121') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('5121', N'Conturi la banci in lei');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '605') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('605', N'Cheltuieli cu energia si apa');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '607') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('607', N'Cheltuieli privind marfurile');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '612') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('612', N'Cheltuieli cu chiriile');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '623') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('623', N'Cheltuieli de marketing');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '627') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('627', N'Cheltuieli bancare');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '628') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('628', N'Alte servicii terti');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '641') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('641', N'Cheltuieli cu salariile');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '6458') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('6458', N'Alte cheltuieli sociale');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '6811') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('6811', N'Cheltuieli cu amortizarea');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '707') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('707', N'Venituri din vanzarea marfurilor');

IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '891') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('891', N'Bilant de deschidere');

INSERT INTO dbo.jurnal_contabil (companie_id, nr_nota, data, tip_document, explicatie, partener, cont, suma, tip_rulaj) VALUES
(@c, 1, '20250101', N'Sold initial', N'Sold initial - Echipamente tehnologice', NULL, N'2131', 180000.00, N'Debit'),
(@c, 1, '20250101', N'Sold initial', N'Sold initial - Echipamente tehnologice', NULL, N'891', 180000.00, N'Credit'),
(@c, 2, '20250101', N'Sold initial', N'Sold initial - Amortizarea echipamentelor', NULL, N'891', 45000.00, N'Debit'),
(@c, 2, '20250101', N'Sold initial', N'Sold initial - Amortizarea echipamentelor', NULL, N'2813', 45000.00, N'Credit'),
(@c, 3, '20250101', N'Sold initial', N'Sold initial - Marfuri', NULL, N'371', 125000.00, N'Debit'),
(@c, 3, '20250101', N'Sold initial', N'Sold initial - Marfuri', NULL, N'891', 125000.00, N'Credit'),
(@c, 4, '20250101', N'Sold initial', N'Sold initial - Clienti', NULL, N'4111', 85000.00, N'Debit'),
(@c, 4, '20250101', N'Sold initial', N'Sold initial - Clienti', NULL, N'891', 85000.00, N'Credit'),
(@c, 5, '20250101', N'Sold initial', N'Sold initial - Conturi la banci in lei', NULL, N'5121', 95000.00, N'Debit'),
(@c, 5, '20250101', N'Sold initial', N'Sold initial - Conturi la banci in lei', NULL, N'891', 95000.00, N'Credit'),
(@c, 6, '20250101', N'Sold initial', N'Sold initial - Furnizori', NULL, N'891', 70000.00, N'Debit'),
(@c, 6, '20250101', N'Sold initial', N'Sold initial - Furnizori', NULL, N'401', 70000.00, N'Credit'),
(@c, 7, '20250101', N'Sold initial', N'Sold initial - Salarii datorate', NULL, N'891', 18000.00, N'Debit'),
(@c, 7, '20250101', N'Sold initial', N'Sold initial - Salarii datorate', NULL, N'421', 18000.00, N'Credit'),
(@c, 8, '20250101', N'Sold initial', N'Sold initial - Credite bancare pe termen lung', NULL, N'891', 90000.00, N'Debit'),
(@c, 8, '20250101', N'Sold initial', N'Sold initial - Credite bancare pe termen lung', NULL, N'1621', 90000.00, N'Credit'),
(@c, 9, '20250101', N'Sold initial', N'Sold initial - Capital subscris varsat', NULL, N'891', 150000.00, N'Debit'),
(@c, 9, '20250101', N'Sold initial', N'Sold initial - Capital subscris varsat', NULL, N'1012', 150000.00, N'Credit'),
(@c, 10, '20250101', N'Sold initial', N'Sold initial - Rezerve legale', NULL, N'891', 12000.00, N'Debit'),
(@c, 10, '20250101', N'Sold initial', N'Sold initial - Rezerve legale', NULL, N'1061', 12000.00, N'Credit'),
(@c, 11, '20250101', N'Sold initial', N'Sold initial - Rezultatul reportat', NULL, N'891', 100000.00, N'Debit'),
(@c, 11, '20250101', N'Sold initial', N'Sold initial - Rezultatul reportat', NULL, N'1171', 100000.00, N'Credit'),
(@c, 12, '20250131', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 185000.00, N'Debit'),
(@c, 12, '20250131', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 185000.00, N'Credit'),
(@c, 13, '20250131', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 35150.00, N'Debit'),
(@c, 13, '20250131', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 35150.00, N'Credit'),
(@c, 14, '20250131', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 171717.00, N'Debit'),
(@c, 14, '20250131', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 171717.00, N'Credit'),
(@c, 15, '20250131', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 126170.00, N'Debit'),
(@c, 15, '20250131', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 126170.00, N'Credit'),
(@c, 16, '20250131', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 23972.30, N'Debit'),
(@c, 16, '20250131', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 23972.30, N'Credit'),
(@c, 17, '20250131', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 117110.99, N'Debit'),
(@c, 17, '20250131', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 117110.99, N'Credit'),
(@c, 18, '20250131', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 114700.00, N'Debit'),
(@c, 18, '20250131', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 114700.00, N'Credit'),
(@c, 19, '20250131', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 19, '20250131', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 20, '20250131', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 5200.00, N'Debit'),
(@c, 20, '20250131', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 5200.00, N'Credit'),
(@c, 21, '20250131', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 62000.00, N'Debit'),
(@c, 21, '20250131', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 62000.00, N'Credit'),
(@c, 22, '20250131', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 6500.00, N'Debit'),
(@c, 22, '20250131', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 6500.00, N'Credit'),
(@c, 23, '20250131', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 8500.00, N'Debit'),
(@c, 23, '20250131', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 8500.00, N'Credit'),
(@c, 24, '20250131', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 44640.00, N'Debit'),
(@c, 24, '20250131', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 44640.00, N'Credit'),
(@c, 25, '20250131', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 14260.00, N'Debit'),
(@c, 25, '20250131', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 14260.00, N'Credit'),
(@c, 26, '20250131', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 14260.00, N'Debit'),
(@c, 26, '20250131', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 14260.00, N'Credit'),
(@c, 27, '20250131', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 27, '20250131', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 28, '20250131', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 28, '20250131', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 29, '20250131', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 29, '20250131', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 30, '20250228', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 192000.00, N'Debit'),
(@c, 30, '20250228', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 192000.00, N'Credit'),
(@c, 31, '20250228', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 36480.00, N'Debit'),
(@c, 31, '20250228', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 36480.00, N'Credit'),
(@c, 32, '20250228', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 178214.40, N'Debit'),
(@c, 32, '20250228', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 178214.40, N'Credit'),
(@c, 33, '20250228', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 130944.00, N'Debit'),
(@c, 33, '20250228', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 130944.00, N'Credit'),
(@c, 34, '20250228', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 24879.36, N'Debit'),
(@c, 34, '20250228', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 24879.36, N'Credit'),
(@c, 35, '20250228', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 121542.22, N'Debit'),
(@c, 35, '20250228', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 121542.22, N'Credit'),
(@c, 36, '20250228', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 119040.00, N'Debit'),
(@c, 36, '20250228', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 119040.00, N'Credit'),
(@c, 37, '20250228', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 37, '20250228', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 38, '20250228', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 4800.00, N'Debit'),
(@c, 38, '20250228', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 4800.00, N'Credit'),
(@c, 39, '20250228', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 62000.00, N'Debit'),
(@c, 39, '20250228', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 62000.00, N'Credit'),
(@c, 40, '20250228', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 7000.00, N'Debit'),
(@c, 40, '20250228', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 7000.00, N'Credit'),
(@c, 41, '20250228', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 8200.00, N'Debit'),
(@c, 41, '20250228', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 8200.00, N'Credit'),
(@c, 42, '20250228', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 44640.00, N'Debit'),
(@c, 42, '20250228', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 44640.00, N'Credit'),
(@c, 43, '20250228', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 14260.00, N'Debit'),
(@c, 43, '20250228', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 14260.00, N'Credit'),
(@c, 44, '20250228', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 14260.00, N'Debit'),
(@c, 44, '20250228', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 14260.00, N'Credit'),
(@c, 45, '20250228', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 45, '20250228', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 46, '20250228', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 46, '20250228', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 47, '20250228', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 47, '20250228', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 48, '20250331', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 205000.00, N'Debit'),
(@c, 48, '20250331', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 205000.00, N'Credit'),
(@c, 49, '20250331', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 38950.00, N'Debit'),
(@c, 49, '20250331', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 38950.00, N'Credit'),
(@c, 50, '20250331', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 190281.00, N'Debit'),
(@c, 50, '20250331', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 190281.00, N'Credit'),
(@c, 51, '20250331', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 139810.00, N'Debit'),
(@c, 51, '20250331', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 139810.00, N'Credit'),
(@c, 52, '20250331', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 26563.90, N'Debit'),
(@c, 52, '20250331', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 26563.90, N'Credit'),
(@c, 53, '20250331', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 129771.64, N'Debit'),
(@c, 53, '20250331', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 129771.64, N'Credit'),
(@c, 54, '20250331', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 127100.00, N'Debit'),
(@c, 54, '20250331', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 127100.00, N'Credit'),
(@c, 55, '20250331', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 55, '20250331', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 56, '20250331', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 4500.00, N'Debit'),
(@c, 56, '20250331', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 4500.00, N'Credit'),
(@c, 57, '20250331', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 64000.00, N'Debit'),
(@c, 57, '20250331', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 64000.00, N'Credit'),
(@c, 58, '20250331', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 7500.00, N'Debit'),
(@c, 58, '20250331', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 7500.00, N'Credit'),
(@c, 59, '20250331', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 9000.00, N'Debit'),
(@c, 59, '20250331', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 9000.00, N'Credit'),
(@c, 60, '20250331', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 46080.00, N'Debit'),
(@c, 60, '20250331', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 46080.00, N'Credit'),
(@c, 61, '20250331', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 14720.00, N'Debit'),
(@c, 61, '20250331', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 14720.00, N'Credit'),
(@c, 62, '20250331', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 14720.00, N'Debit'),
(@c, 62, '20250331', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 14720.00, N'Credit'),
(@c, 63, '20250331', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 63, '20250331', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 64, '20250331', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 64, '20250331', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 65, '20250331', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 65, '20250331', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 66, '20250430', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 198000.00, N'Debit'),
(@c, 66, '20250430', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 198000.00, N'Credit'),
(@c, 67, '20250430', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 37620.00, N'Debit'),
(@c, 67, '20250430', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 37620.00, N'Credit'),
(@c, 68, '20250430', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 183783.60, N'Debit'),
(@c, 68, '20250430', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 183783.60, N'Credit'),
(@c, 69, '20250430', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 135036.00, N'Debit'),
(@c, 69, '20250430', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 135036.00, N'Credit'),
(@c, 70, '20250430', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 25656.84, N'Debit'),
(@c, 70, '20250430', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 25656.84, N'Credit'),
(@c, 71, '20250430', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 125340.42, N'Debit'),
(@c, 71, '20250430', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 125340.42, N'Credit'),
(@c, 72, '20250430', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 122760.00, N'Debit'),
(@c, 72, '20250430', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 122760.00, N'Credit'),
(@c, 73, '20250430', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 73, '20250430', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 74, '20250430', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 5100.00, N'Debit'),
(@c, 74, '20250430', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 5100.00, N'Credit'),
(@c, 75, '20250430', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 64000.00, N'Debit'),
(@c, 75, '20250430', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 64000.00, N'Credit'),
(@c, 76, '20250430', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 7000.00, N'Debit'),
(@c, 76, '20250430', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 7000.00, N'Credit'),
(@c, 77, '20250430', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 8800.00, N'Debit'),
(@c, 77, '20250430', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 8800.00, N'Credit'),
(@c, 78, '20250430', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 46080.00, N'Debit'),
(@c, 78, '20250430', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 46080.00, N'Credit'),
(@c, 79, '20250430', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 14720.00, N'Debit'),
(@c, 79, '20250430', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 14720.00, N'Credit'),
(@c, 80, '20250430', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 14720.00, N'Debit'),
(@c, 80, '20250430', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 14720.00, N'Credit'),
(@c, 81, '20250430', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 81, '20250430', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 82, '20250430', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 82, '20250430', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 83, '20250430', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 83, '20250430', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 84, '20250531', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 218000.00, N'Debit'),
(@c, 84, '20250531', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 218000.00, N'Credit'),
(@c, 85, '20250531', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 41420.00, N'Debit'),
(@c, 85, '20250531', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 41420.00, N'Credit'),
(@c, 86, '20250531', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 202347.60, N'Debit'),
(@c, 86, '20250531', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 202347.60, N'Credit'),
(@c, 87, '20250531', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 148676.00, N'Debit'),
(@c, 87, '20250531', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 148676.00, N'Credit'),
(@c, 88, '20250531', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 28248.44, N'Debit'),
(@c, 88, '20250531', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 28248.44, N'Credit'),
(@c, 89, '20250531', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 138001.06, N'Debit'),
(@c, 89, '20250531', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 138001.06, N'Credit'),
(@c, 90, '20250531', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 135160.00, N'Debit'),
(@c, 90, '20250531', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 135160.00, N'Credit'),
(@c, 91, '20250531', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 91, '20250531', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 92, '20250531', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 5600.00, N'Debit'),
(@c, 92, '20250531', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 5600.00, N'Credit'),
(@c, 93, '20250531', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 66000.00, N'Debit'),
(@c, 93, '20250531', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 66000.00, N'Credit'),
(@c, 94, '20250531', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 8500.00, N'Debit'),
(@c, 94, '20250531', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 8500.00, N'Credit'),
(@c, 95, '20250531', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 9500.00, N'Debit'),
(@c, 95, '20250531', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 9500.00, N'Credit'),
(@c, 96, '20250531', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 47520.00, N'Debit'),
(@c, 96, '20250531', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 47520.00, N'Credit'),
(@c, 97, '20250531', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 15180.00, N'Debit'),
(@c, 97, '20250531', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 15180.00, N'Credit'),
(@c, 98, '20250531', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 15180.00, N'Debit'),
(@c, 98, '20250531', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 15180.00, N'Credit'),
(@c, 99, '20250531', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 99, '20250531', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 100, '20250531', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 100, '20250531', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 101, '20250531', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 101, '20250531', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 102, '20250630', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 225000.00, N'Debit'),
(@c, 102, '20250630', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 225000.00, N'Credit'),
(@c, 103, '20250630', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 42750.00, N'Debit'),
(@c, 103, '20250630', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 42750.00, N'Credit'),
(@c, 104, '20250630', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 208845.00, N'Debit'),
(@c, 104, '20250630', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 208845.00, N'Credit'),
(@c, 105, '20250630', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 153450.00, N'Debit'),
(@c, 105, '20250630', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 153450.00, N'Credit'),
(@c, 106, '20250630', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 29155.50, N'Debit'),
(@c, 106, '20250630', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 29155.50, N'Credit'),
(@c, 107, '20250630', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 142432.29, N'Debit'),
(@c, 107, '20250630', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 142432.29, N'Credit'),
(@c, 108, '20250630', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 139500.00, N'Debit'),
(@c, 108, '20250630', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 139500.00, N'Credit'),
(@c, 109, '20250630', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 109, '20250630', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 110, '20250630', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 6200.00, N'Debit'),
(@c, 110, '20250630', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 6200.00, N'Credit'),
(@c, 111, '20250630', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 66000.00, N'Debit'),
(@c, 111, '20250630', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 66000.00, N'Credit'),
(@c, 112, '20250630', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 9000.00, N'Debit'),
(@c, 112, '20250630', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 9000.00, N'Credit'),
(@c, 113, '20250630', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 9200.00, N'Debit'),
(@c, 113, '20250630', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 9200.00, N'Credit'),
(@c, 114, '20250630', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 47520.00, N'Debit'),
(@c, 114, '20250630', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 47520.00, N'Credit'),
(@c, 115, '20250630', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 15180.00, N'Debit'),
(@c, 115, '20250630', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 15180.00, N'Credit'),
(@c, 116, '20250630', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 15180.00, N'Debit'),
(@c, 116, '20250630', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 15180.00, N'Credit'),
(@c, 117, '20250630', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 117, '20250630', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 118, '20250630', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 118, '20250630', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 119, '20250630', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 119, '20250630', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 120, '20250731', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 232000.00, N'Debit'),
(@c, 120, '20250731', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 232000.00, N'Credit'),
(@c, 121, '20250731', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 44080.00, N'Debit'),
(@c, 121, '20250731', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 44080.00, N'Credit'),
(@c, 122, '20250731', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 215342.40, N'Debit'),
(@c, 122, '20250731', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 215342.40, N'Credit'),
(@c, 123, '20250731', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 158224.00, N'Debit'),
(@c, 123, '20250731', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 158224.00, N'Credit'),
(@c, 124, '20250731', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 30062.56, N'Debit'),
(@c, 124, '20250731', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 30062.56, N'Credit'),
(@c, 125, '20250731', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 146863.52, N'Debit'),
(@c, 125, '20250731', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 146863.52, N'Credit'),
(@c, 126, '20250731', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 143840.00, N'Debit'),
(@c, 126, '20250731', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 143840.00, N'Credit'),
(@c, 127, '20250731', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 127, '20250731', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 128, '20250731', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 7100.00, N'Debit'),
(@c, 128, '20250731', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 7100.00, N'Credit'),
(@c, 129, '20250731', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 68000.00, N'Debit'),
(@c, 129, '20250731', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 68000.00, N'Credit'),
(@c, 130, '20250731', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 9500.00, N'Debit'),
(@c, 130, '20250731', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 9500.00, N'Credit'),
(@c, 131, '20250731', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 9800.00, N'Debit'),
(@c, 131, '20250731', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 9800.00, N'Credit'),
(@c, 132, '20250731', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 48960.00, N'Debit'),
(@c, 132, '20250731', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 48960.00, N'Credit'),
(@c, 133, '20250731', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 15640.00, N'Debit'),
(@c, 133, '20250731', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 15640.00, N'Credit'),
(@c, 134, '20250731', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 15640.00, N'Debit'),
(@c, 134, '20250731', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 15640.00, N'Credit'),
(@c, 135, '20250731', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 135, '20250731', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 136, '20250731', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 136, '20250731', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 137, '20250731', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 137, '20250731', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 138, '20250831', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 228000.00, N'Debit'),
(@c, 138, '20250831', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 228000.00, N'Credit'),
(@c, 139, '20250831', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 43320.00, N'Debit'),
(@c, 139, '20250831', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 43320.00, N'Credit'),
(@c, 140, '20250831', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 211629.60, N'Debit'),
(@c, 140, '20250831', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 211629.60, N'Credit'),
(@c, 141, '20250831', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 155496.00, N'Debit'),
(@c, 141, '20250831', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 155496.00, N'Credit'),
(@c, 142, '20250831', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 29544.24, N'Debit'),
(@c, 142, '20250831', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 29544.24, N'Credit'),
(@c, 143, '20250831', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 144331.39, N'Debit'),
(@c, 143, '20250831', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 144331.39, N'Credit'),
(@c, 144, '20250831', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 141360.00, N'Debit'),
(@c, 144, '20250831', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 141360.00, N'Credit'),
(@c, 145, '20250831', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 145, '20250831', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 146, '20250831', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 6800.00, N'Debit'),
(@c, 146, '20250831', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 6800.00, N'Credit'),
(@c, 147, '20250831', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 68000.00, N'Debit'),
(@c, 147, '20250831', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 68000.00, N'Credit'),
(@c, 148, '20250831', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 9000.00, N'Debit'),
(@c, 148, '20250831', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 9000.00, N'Credit'),
(@c, 149, '20250831', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 9600.00, N'Debit'),
(@c, 149, '20250831', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 9600.00, N'Credit'),
(@c, 150, '20250831', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 48960.00, N'Debit'),
(@c, 150, '20250831', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 48960.00, N'Credit'),
(@c, 151, '20250831', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 15640.00, N'Debit'),
(@c, 151, '20250831', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 15640.00, N'Credit'),
(@c, 152, '20250831', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 15640.00, N'Debit'),
(@c, 152, '20250831', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 15640.00, N'Credit'),
(@c, 153, '20250831', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 153, '20250831', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 154, '20250831', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 154, '20250831', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 155, '20250831', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 155, '20250831', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 156, '20250930', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 245000.00, N'Debit'),
(@c, 156, '20250930', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 245000.00, N'Credit'),
(@c, 157, '20250930', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 46550.00, N'Debit'),
(@c, 157, '20250930', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 46550.00, N'Credit'),
(@c, 158, '20250930', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 227409.00, N'Debit'),
(@c, 158, '20250930', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 227409.00, N'Credit'),
(@c, 159, '20250930', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 167090.00, N'Debit'),
(@c, 159, '20250930', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 167090.00, N'Credit'),
(@c, 160, '20250930', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 31747.10, N'Debit'),
(@c, 160, '20250930', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 31747.10, N'Credit'),
(@c, 161, '20250930', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 155092.94, N'Debit'),
(@c, 161, '20250930', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 155092.94, N'Credit'),
(@c, 162, '20250930', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 151900.00, N'Debit'),
(@c, 162, '20250930', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 151900.00, N'Credit'),
(@c, 163, '20250930', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 163, '20250930', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 164, '20250930', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 5900.00, N'Debit'),
(@c, 164, '20250930', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 5900.00, N'Credit'),
(@c, 165, '20250930', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 68000.00, N'Debit'),
(@c, 165, '20250930', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 68000.00, N'Credit'),
(@c, 166, '20250930', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 10000.00, N'Debit'),
(@c, 166, '20250930', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 10000.00, N'Credit'),
(@c, 167, '20250930', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 10500.00, N'Debit'),
(@c, 167, '20250930', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 10500.00, N'Credit'),
(@c, 168, '20250930', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 48960.00, N'Debit'),
(@c, 168, '20250930', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 48960.00, N'Credit'),
(@c, 169, '20250930', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 15640.00, N'Debit'),
(@c, 169, '20250930', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 15640.00, N'Credit'),
(@c, 170, '20250930', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 15640.00, N'Debit'),
(@c, 170, '20250930', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 15640.00, N'Credit'),
(@c, 171, '20250930', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 171, '20250930', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 172, '20250930', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 172, '20250930', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 173, '20250930', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 173, '20250930', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 174, '20251031', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 252000.00, N'Debit'),
(@c, 174, '20251031', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 252000.00, N'Credit'),
(@c, 175, '20251031', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 47880.00, N'Debit'),
(@c, 175, '20251031', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 47880.00, N'Credit'),
(@c, 176, '20251031', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 233906.40, N'Debit'),
(@c, 176, '20251031', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 233906.40, N'Credit'),
(@c, 177, '20251031', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 171864.00, N'Debit'),
(@c, 177, '20251031', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 171864.00, N'Credit'),
(@c, 178, '20251031', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 32654.16, N'Debit'),
(@c, 178, '20251031', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 32654.16, N'Credit'),
(@c, 179, '20251031', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 159524.16, N'Debit'),
(@c, 179, '20251031', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 159524.16, N'Credit'),
(@c, 180, '20251031', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 156240.00, N'Debit'),
(@c, 180, '20251031', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 156240.00, N'Credit'),
(@c, 181, '20251031', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 181, '20251031', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 182, '20251031', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 5400.00, N'Debit'),
(@c, 182, '20251031', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 5400.00, N'Credit'),
(@c, 183, '20251031', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 70000.00, N'Debit'),
(@c, 183, '20251031', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 70000.00, N'Credit'),
(@c, 184, '20251031', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 10500.00, N'Debit'),
(@c, 184, '20251031', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 10500.00, N'Credit'),
(@c, 185, '20251031', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 10800.00, N'Debit'),
(@c, 185, '20251031', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 10800.00, N'Credit'),
(@c, 186, '20251031', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 50400.00, N'Debit'),
(@c, 186, '20251031', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 50400.00, N'Credit'),
(@c, 187, '20251031', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 16100.00, N'Debit'),
(@c, 187, '20251031', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 16100.00, N'Credit'),
(@c, 188, '20251031', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 16100.00, N'Debit'),
(@c, 188, '20251031', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 16100.00, N'Credit'),
(@c, 189, '20251031', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 189, '20251031', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 190, '20251031', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 190, '20251031', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 191, '20251031', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 191, '20251031', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 192, '20251130', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 268000.00, N'Debit'),
(@c, 192, '20251130', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 268000.00, N'Credit'),
(@c, 193, '20251130', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 50920.00, N'Debit'),
(@c, 193, '20251130', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 50920.00, N'Credit'),
(@c, 194, '20251130', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 280649.60, N'Debit'),
(@c, 194, '20251130', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 280649.60, N'Credit'),
(@c, 195, '20251130', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 182776.00, N'Debit'),
(@c, 195, '20251130', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 182776.00, N'Credit'),
(@c, 196, '20251130', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 34727.44, N'Debit'),
(@c, 196, '20251130', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 34727.44, N'Credit'),
(@c, 197, '20251130', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 169652.68, N'Debit'),
(@c, 197, '20251130', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 169652.68, N'Credit'),
(@c, 198, '20251130', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 166160.00, N'Debit'),
(@c, 198, '20251130', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 166160.00, N'Credit'),
(@c, 199, '20251130', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 199, '20251130', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 200, '20251130', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 5700.00, N'Debit'),
(@c, 200, '20251130', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 5700.00, N'Credit'),
(@c, 201, '20251130', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 70000.00, N'Debit'),
(@c, 201, '20251130', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 70000.00, N'Credit'),
(@c, 202, '20251130', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 11500.00, N'Debit'),
(@c, 202, '20251130', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 11500.00, N'Credit'),
(@c, 203, '20251130', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 11500.00, N'Debit'),
(@c, 203, '20251130', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 11500.00, N'Credit'),
(@c, 204, '20251130', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 50400.00, N'Debit'),
(@c, 204, '20251130', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 50400.00, N'Credit'),
(@c, 205, '20251130', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 16100.00, N'Debit'),
(@c, 205, '20251130', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 16100.00, N'Credit'),
(@c, 206, '20251130', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 16100.00, N'Debit'),
(@c, 206, '20251130', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 16100.00, N'Credit'),
(@c, 207, '20251130', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 207, '20251130', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 208, '20251130', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 208, '20251130', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 209, '20251130', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 209, '20251130', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit'),
(@c, 210, '20251231', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'4111', 295000.00, N'Debit'),
(@c, 210, '20251231', N'Factura client', N'Facturi vanzare marfuri/servicii', N'Clienti diversi', N'707', 295000.00, N'Credit'),
(@c, 211, '20251231', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4111', 56050.00, N'Debit'),
(@c, 211, '20251231', N'Factura client', N'TVA colectata', N'Clienti diversi', N'4427', 56050.00, N'Credit'),
(@c, 212, '20251231', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'5121', 308924.00, N'Debit'),
(@c, 212, '20251231', N'Extras bancar', N'Incasari clienti', N'Clienti diversi', N'4111', 308924.00, N'Credit'),
(@c, 213, '20251231', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'371', 201190.00, N'Debit'),
(@c, 213, '20251231', N'Factura furnizor', N'Achizitii marfuri', N'Furnizori diversi', N'401', 201190.00, N'Credit'),
(@c, 214, '20251231', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'4426', 38226.10, N'Debit'),
(@c, 214, '20251231', N'Factura furnizor', N'TVA deductibila', N'Furnizori diversi', N'401', 38226.10, N'Credit'),
(@c, 215, '20251231', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'401', 186744.56, N'Debit'),
(@c, 215, '20251231', N'Extras bancar', N'Plati furnizori', N'Furnizori diversi', N'5121', 186744.56, N'Credit'),
(@c, 216, '20251231', N'Nota contabila', N'Descarcare gestiune', NULL, N'607', 182900.00, N'Debit'),
(@c, 216, '20251231', N'Nota contabila', N'Descarcare gestiune', NULL, N'371', 182900.00, N'Credit'),
(@c, 217, '20251231', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'612', 12000.00, N'Debit'),
(@c, 217, '20251231', N'Factura/nota contabila', N'Chirii', N'Furnizori si personal', N'401', 12000.00, N'Credit'),
(@c, 218, '20251231', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'605', 6500.00, N'Debit'),
(@c, 218, '20251231', N'Factura/nota contabila', N'Energie si apa', N'Furnizori si personal', N'401', 6500.00, N'Credit'),
(@c, 219, '20251231', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'641', 72000.00, N'Debit'),
(@c, 219, '20251231', N'Factura/nota contabila', N'Salarii', N'Furnizori si personal', N'421', 72000.00, N'Credit'),
(@c, 220, '20251231', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'623', 13000.00, N'Debit'),
(@c, 220, '20251231', N'Factura/nota contabila', N'Marketing', N'Furnizori si personal', N'401', 13000.00, N'Credit'),
(@c, 221, '20251231', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'628', 12500.00, N'Debit'),
(@c, 221, '20251231', N'Factura/nota contabila', N'Alte servicii', N'Furnizori si personal', N'401', 12500.00, N'Credit'),
(@c, 222, '20251231', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'421', 51840.00, N'Debit'),
(@c, 222, '20251231', N'Extras bancar', N'Plata salarii nete (simplificat)', N'Personal', N'5121', 51840.00, N'Credit'),
(@c, 223, '20251231', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'6458', 16560.00, N'Debit'),
(@c, 223, '20251231', N'Nota contabila', N'Contributii salariale (simplificat)', NULL, N'431', 16560.00, N'Credit'),
(@c, 224, '20251231', N'Extras bancar', N'Plata contributii salariale', NULL, N'431', 16560.00, N'Debit'),
(@c, 224, '20251231', N'Extras bancar', N'Plata contributii salariale', NULL, N'5121', 16560.00, N'Credit'),
(@c, 225, '20251231', N'Nota contabila', N'Amortizare lunara', NULL, N'6811', 3000.00, N'Debit'),
(@c, 225, '20251231', N'Nota contabila', N'Amortizare lunara', NULL, N'2813', 3000.00, N'Credit'),
(@c, 226, '20251231', N'Extras bancar', N'Rambursare principal credit', NULL, N'1621', 2500.00, N'Debit'),
(@c, 226, '20251231', N'Extras bancar', N'Rambursare principal credit', NULL, N'5121', 2500.00, N'Credit'),
(@c, 227, '20251231', N'Extras bancar', N'Comisioane bancare', NULL, N'627', 350.00, N'Debit'),
(@c, 227, '20251231', N'Extras bancar', N'Comisioane bancare', NULL, N'5121', 350.00, N'Credit');

INSERT INTO dbo.balanta_conturi (companie_id, an, cont, rulaj_debitor, rulaj_creditor, sold_final_debitor, sold_final_creditor) VALUES
(@c, 2025, N'1012', 0.00, 150000.00, 0.00, 150000.00),
(@c, 2025, N'1061', 0.00, 12000.00, 0.00, 12000.00),
(@c, 2025, N'1171', 0.00, 100000.00, 0.00, 100000.00),
(@c, 2025, N'1621', 30000.00, 90000.00, 0.00, 60000.00),
(@c, 2025, N'2131', 180000.00, 0.00, 180000.00, 0.00),
(@c, 2025, N'2813', 0.00, 81000.00, 0.00, 81000.00),
(@c, 2025, N'371', 1995726.00, 1700660.00, 295066.00, 0.00),
(@c, 2025, N'401', 1736407.87, 2735863.94, 0.00, 999456.07),
(@c, 2025, N'4111', 3349170.00, 2613049.60, 736120.40, 0.00),
(@c, 2025, N'421', 576000.00, 818000.00, 0.00, 242000.00),
(@c, 2025, N'431', 184000.00, 184000.00, 0.00, 0.00),
(@c, 2025, N'4426', 355437.94, 0.00, 355437.94, 0.00),
(@c, 2025, N'4427', 0.00, 521170.00, 0.00, 521170.00),
(@c, 2025, N'5121', 2708049.60, 2530607.87, 177441.73, 0.00),
(@c, 2025, N'605', 68800.00, 0.00, 68800.00, 0.00),
(@c, 2025, N'607', 1700660.00, 0.00, 1700660.00, 0.00),
(@c, 2025, N'612', 144000.00, 0.00, 144000.00, 0.00),
(@c, 2025, N'623', 109000.00, 0.00, 109000.00, 0.00),
(@c, 2025, N'627', 4200.00, 0.00, 4200.00, 0.00),
(@c, 2025, N'628', 117900.00, 0.00, 117900.00, 0.00),
(@c, 2025, N'641', 800000.00, 0.00, 800000.00, 0.00),
(@c, 2025, N'6458', 184000.00, 0.00, 184000.00, 0.00),
(@c, 2025, N'6811', 36000.00, 0.00, 36000.00, 0.00),
(@c, 2025, N'707', 0.00, 2743000.00, 0.00, 2743000.00),
(@c, 2025, N'891', 485000.00, 485000.00, 0.00, 0.00);

INSERT INTO dbo.cont_profit_pierdere (companie_id, luna, venituri_707, cost_marfuri_607, marja_bruta, chirii_612, utilitati_605, salarii_641, contributii_6458, marketing_623, alte_servicii_628, amortizare_6811, comisioane_627, rezultat_operational) VALUES
(@c, N'2025-01', 185000.00, 114700.00, 70300.00, 12000.00, 5200.00, 62000.00, 14260.00, 6500.00, 8500.00, 3000.00, 350.00, -41510.00),
(@c, N'2025-02', 192000.00, 119040.00, 72960.00, 12000.00, 4800.00, 62000.00, 14260.00, 7000.00, 8200.00, 3000.00, 350.00, -38650.00),
(@c, N'2025-03', 205000.00, 127100.00, 77900.00, 12000.00, 4500.00, 64000.00, 14720.00, 7500.00, 9000.00, 3000.00, 350.00, -37170.00),
(@c, N'2025-04', 198000.00, 122760.00, 75240.00, 12000.00, 5100.00, 64000.00, 14720.00, 7000.00, 8800.00, 3000.00, 350.00, -39730.00),
(@c, N'2025-05', 218000.00, 135160.00, 82840.00, 12000.00, 5600.00, 66000.00, 15180.00, 8500.00, 9500.00, 3000.00, 350.00, -37290.00),
(@c, N'2025-06', 225000.00, 139500.00, 85500.00, 12000.00, 6200.00, 66000.00, 15180.00, 9000.00, 9200.00, 3000.00, 350.00, -35430.00),
(@c, N'2025-07', 232000.00, 143840.00, 88160.00, 12000.00, 7100.00, 68000.00, 15640.00, 9500.00, 9800.00, 3000.00, 350.00, -37230.00),
(@c, N'2025-08', 228000.00, 141360.00, 86640.00, 12000.00, 6800.00, 68000.00, 15640.00, 9000.00, 9600.00, 3000.00, 350.00, -37750.00),
(@c, N'2025-09', 245000.00, 151900.00, 93100.00, 12000.00, 5900.00, 68000.00, 15640.00, 10000.00, 10500.00, 3000.00, 350.00, -32290.00),
(@c, N'2025-10', 252000.00, 156240.00, 95760.00, 12000.00, 5400.00, 70000.00, 16100.00, 10500.00, 10800.00, 3000.00, 350.00, -32390.00),
(@c, N'2025-11', 268000.00, 166160.00, 101840.00, 12000.00, 5700.00, 70000.00, 16100.00, 11500.00, 11500.00, 3000.00, 350.00, -28310.00),
(@c, N'2025-12', 295000.00, 182900.00, 112100.00, 12000.00, 6500.00, 72000.00, 16560.00, 13000.00, 12500.00, 3000.00, 350.00, -23810.00);

INSERT INTO dbo.cash_flow (companie_id, luna, incasari_clienti, plati_furnizori, plati_salarii_nete, plati_taxe_contributii, alte_plati_credit_banca, flux_net, numerar_final) VALUES
(@c, N'2025-01', 171717.00, 117110.99, 44640.00, 14260.00, 35050.00, -39343.99, 55656.01),
(@c, N'2025-02', 178214.40, 121542.22, 44640.00, 14260.00, 34850.00, -37077.82, 18578.19),
(@c, N'2025-03', 190281.00, 129771.64, 46080.00, 14720.00, 35850.00, -36140.64, -17562.45),
(@c, N'2025-04', 183783.60, 125340.42, 46080.00, 14720.00, 35750.00, -38106.82, -55669.27),
(@c, N'2025-05', 202347.60, 138001.06, 47520.00, 15180.00, 38450.00, -36803.46, -92472.73),
(@c, N'2025-06', 208845.00, 142432.29, 47520.00, 15180.00, 39250.00, -35537.29, -128010.02),
(@c, N'2025-07', 215342.40, 146863.52, 48960.00, 15640.00, 41250.00, -37371.12, -165381.14),
(@c, N'2025-08', 211629.60, 144331.39, 48960.00, 15640.00, 40250.00, -37551.79, -202932.93),
(@c, N'2025-09', 227409.00, 155092.94, 48960.00, 15640.00, 41250.00, -33533.94, -236466.87),
(@c, N'2025-10', 233906.40, 159524.16, 50400.00, 16100.00, 41550.00, -33667.76, -270134.63),
(@c, N'2025-11', 280649.60, 169652.68, 50400.00, 16100.00, 43550.00, 946.92, -269187.71),
(@c, N'2025-12', 308924.00, 186744.56, 51840.00, 16560.00, 46850.00, 6929.44, -262258.27);

INSERT INTO dbo.bilant_simplificat (companie_id, an, ordine, pozitie, valoare) VALUES
(@c, 2025, 1, N'Imobilizari corporale nete', 99000.00),
(@c, 2025, 2, N'Stocuri', 295066.00),
(@c, 2025, 3, N'Creante clienti', 736120.40),
(@c, 2025, 4, N'Disponibilitati banesti', -262258.27),
(@c, 2025, 5, N'Capitaluri proprii initiale (capital + rezerve + rezultat reportat)', 262000.00),
(@c, 2025, 6, N'Credit bancar ramas', 60000.00),
(@c, 2025, 7, N'Furnizori (estimativ)', 559756.07),
(@c, 2025, 8, N'Rezultat cumulat / ajustare de echilibrare demo', -13827.94),
(@c, 2025, 9, N'TOTAL ACTIV', 867928.13),
(@c, 2025, 10, N'TOTAL PASIV', 867928.13);

COMMIT;
GO

SELECT 'Done' AS status, (SELECT COUNT(*) FROM dbo.jurnal_contabil) AS journal_lines;
GO
