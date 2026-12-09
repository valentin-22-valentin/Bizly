# Baza de date Hackathon

SQL Server. Conține datele din `date_demo_imm_ai_managerial.xlsx` și tabelele aplicației Bizly. Secțiunea „Firma mea” citește direct tabelele contabile de aici.

## Instalare pe alt calculator

1. Deschide `Hackathon_complet.sql` în SQL Server Management Studio (SSMS).
2. Apasă **F5**. Scriptul creează baza `Hackathon`, tabelele și datele demo. La final apare „Gata” și 454 de linii de jurnal.

Poate fi rulat din nou oricând: creează doar ce lipsește și reîncarcă firma demo.

Conectare: server `localhost`, baza `Hackathon`, Windows Authentication. Din Python:

```python
import pyodbc  # pip install pyodbc
cnx = pyodbc.connect("DRIVER={ODBC Driver 17 for SQL Server};SERVER=localhost;DATABASE=Hackathon;"
                     "Trusted_Connection=yes;TrustServerCertificate=yes")
```

## Tabelele contabile

Fiecare foaie din Excel are un tabel, cu aceleași coloane:

| Foaia din Excel | Tabel | Rânduri | Conținut |
|---|---|---|---|
| Citeste-ma | `companii` | 1 | firma, moneda, TVA, perioada |
| Jurnal_contabil | `jurnal_contabil` | 454 | o linie Debit și una Credit pentru fiecare notă |
| Balanta_conturi | `balanta_conturi` | 25 | rulaje și solduri pe cont |
| Balanta_conturi | `plan_conturi` | 25 | cont → denumire |
| Cont_profit_pierdere | `cont_profit_pierdere` | 12 | venituri și cheltuieli pe lună |
| Cash_flow | `cash_flow` | 12 | încasări și plăți pe lună |
| Bilant_simplificat | `bilant_simplificat` | 10 | poziție → valoare |

Vederi gata pentru grafice: `v_indicatori_lunari` (tot ce contează, o linie pe lună), `v_jurnal` și `v_balanta` (cu denumirea contului).

```
users ─┬─ companii ─┬─ jurnal_contabil ──── plan_conturi
       │            ├─ balanta_conturi ──── plan_conturi
       │            ├─ cont_profit_pierdere
       │            ├─ cash_flow
       │            └─ bilant_simplificat
       ├─ searches ─── leads                (B2B: firmele găsite)
       ├─ customer_profiles                 (B2C: clienții ideali descriși de AI)
       └─ chat_messages                     (conversația cu asistentul)
```

## Reguli

- **Filtrează mereu după `companie_id`.** Firma demo are `user_id = NULL` și o vede oricine; celelalte doar proprietarul lor:
  ```sql
  SELECT id, denumire FROM companii WHERE user_id = @user OR user_id IS NULL;
  ```
- `cont` este text (`'4111'`), `luna` este text (`'2025-01'`), sumele sunt `DECIMAL(18,2)`.
- În `bilant_simplificat`, rândurile `TOTAL ...` sunt deja sume; nu le aduna încă o dată.
- Nu redenumi `users`, `sessions`, `searches`, `leads`, `customer_profiles`, `chat_messages`, `activity`: le folosește aplicația. Tabele noi poți adăuga.

## Exemple

```sql
-- graficul principal: venituri, cheltuieli, rezultat pe luni
SELECT luna, venituri, cheltuieli_operationale, rezultat_operational FROM v_indicatori_lunari WHERE companie_id = 1 ORDER BY luna;

-- cele mai mari cheltuieli
SELECT TOP 5 denumire, sold_final_debitor FROM v_balanta WHERE companie_id = 1 AND clasa = '6' ORDER BY sold_final_debitor DESC;
```

## Atenție la cifre

Jurnalul, balanța și contul de profit și pierdere se potrivesc exact. Două lucruri din Excel **nu** se potrivesc:

- **Numerarul la sfârșitul anului:** 177.441,73 RON în balanță (contul 5121), dar −262.258,27 RON în `cash_flow` și bilanț. Diferența de 439.700 RON reprezintă chiriile, utilitățile, marketingul și alte servicii: `cash_flow` le consideră plătite, iar jurnalul le lasă datorie la furnizori (401). Pentru grafice folosește doar `cash_flow`, fără contul 5121.
- **Rezultatul anului:** −421.560 RON în contul de profit și pierdere, dar −13.827,94 RON în bilanț, unde este o ajustare de echilibrare. Folosește prima valoare.
