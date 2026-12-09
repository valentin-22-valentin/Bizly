# The Hackathon database

SQL Server. It holds the data from `date_demo_imm_ai_managerial.xlsx` and the tables of the Bizly app. The "My business" part of the app reads the accounting tables straight from here.

## Setting it up on another computer

1. Open `Hackathon_complet.sql` in SQL Server Management Studio (SSMS).
2. Press **F5**. The script creates the `Hackathon` database, the tables and the demo data. At the end it shows "Done" and 454 journal lines.

It can be run again at any time: it only creates what is missing and reloads the demo company.

Connection: server `localhost`, database `Hackathon`, Windows Authentication. From Python:

```python
import pyodbc  # pip install pyodbc
cnx = pyodbc.connect("DRIVER={ODBC Driver 17 for SQL Server};SERVER=localhost;DATABASE=Hackathon;"
                     "Trusted_Connection=yes;TrustServerCertificate=yes")
```

## The accounting tables

Every sheet of the Excel file has a table with the same columns. The names stay in Romanian, as in the file:

| Excel sheet | Table | Rows | What is in it |
|---|---|---|---|
| Citeste-ma | `companii` | 1 | company, currency, VAT, period |
| Jurnal_contabil | `jurnal_contabil` | 454 | one Debit and one Credit line for every entry |
| Balanta_conturi | `balanta_conturi` | 25 | turnover and balances per account |
| Balanta_conturi | `plan_conturi` | 25 | account → name |
| Cont_profit_pierdere | `cont_profit_pierdere` | 12 | revenue and costs per month |
| Cash_flow | `cash_flow` | 12 | money in and out per month |
| Bilant_simplificat | `bilant_simplificat` | 10 | balance sheet line → value |

Views ready for charts: `v_indicatori_lunari` (everything that matters, one line per month), `v_jurnal` and `v_balanta` (with the account name).

```
users ─┬─ companii ─┬─ jurnal_contabil ──── plan_conturi
       │            ├─ balanta_conturi ──── plan_conturi
       │            ├─ cont_profit_pierdere
       │            ├─ cash_flow
       │            └─ bilant_simplificat
       ├─ searches ─── leads                (B2B: the companies found)
       ├─ customer_profiles                 (B2C: the ideal customers described by the AI)
       └─ chat_messages                     (the conversation with the assistant)
```

## Rules

- **Always filter by `companie_id`.** The demo company has `user_id = NULL` and everybody sees it; the others only their owner:
  ```sql
  SELECT id, denumire FROM companii WHERE user_id = @user OR user_id IS NULL;
  ```
- `cont` is text (`'4111'`), `luna` is text (`'2025-01'`), amounts are `DECIMAL(18,2)`.
- In `bilant_simplificat` the `TOTAL ...` rows are already sums; don't add them up again.
- Don't rename `users`, `sessions`, `searches`, `leads`, `customer_profiles`, `chat_messages` or `activity`: the app uses them. New tables are fine.

## Examples

```sql
-- the main chart: revenue, costs and result by month
SELECT luna, venituri, cheltuieli_operationale, rezultat_operational FROM v_indicatori_lunari WHERE companie_id = 1 ORDER BY luna;

-- the largest costs
SELECT TOP 5 denumire, sold_final_debitor FROM v_balanta WHERE companie_id = 1 AND clasa = '6' ORDER BY sold_final_debitor DESC;
```

## Watch the figures

The journal, the trial balance and the profit and loss account match exactly. Two things in the Excel file do **not** match:

- **Cash at the end of the year:** 177,441.73 RON in the trial balance (account 5121), but −262,258.27 RON in `cash_flow` and in the balance sheet. The 439,700 RON difference is rent, utilities, marketing and other services: `cash_flow` counts them as paid, while the journal leaves them owed to suppliers (401). For charts use only `cash_flow`, not account 5121.
- **Result for the year:** −421,560 RON in the profit and loss account, but −13,827.94 RON in the balance sheet, where it is a balancing adjustment. Use the first one.
