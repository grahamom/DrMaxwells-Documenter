# Tableau Consolidated Documentation Report

Author: Ruaidhrí Maxwell | Generated: 2026-12-06T10:18:49.428Z

## Offline Executive Round-Up

- Portfolio Scope: Audited 1 Tableau file(s) (1 workbook(s)) containing 9 calculated field(s), 1 Custom SQL block(s), and 0 workflow step(s).
- Most Popular Underlying Tables & Sources: Ranked #1-2 across this load are "sales_orders#csv" (textscan, used in 1 file), "Custom SQL: Regional_Budget_SQL" (snowflake, used in 1 file).
- Highest Logic Complexity: "Executive_Sales_Analytics" ranks #1 with complexity score 49 (2 LOD expression(s), 2 table calc(s), 1 Custom SQL block(s)). Key calculations: MoM Margin Variance, Regional Revenue Share, Customer Lifetime Spend.
- Cleanup Opportunity: Detected 1 calculated field(s) not referenced by any worksheet or downstream calculation, ideal candidates for deprecation during migration.
- Usage & Last-Opened Telemetry (Offline Mode): File XML/JSON metadata does not store view counts. Connect Tableau Server PostgreSQL (TABLEAU_PG_URL) or import a Postgres CSV export to populate last-opened dates and most-used rankings.

### Tables & Data Sources Ranked by Popularity

| Rank | Table / Source | Connector | Files | Fields | Used In |
| ---: | --- | --- | ---: | ---: | --- |
| 1 | sales_orders#csv | textscan | 1 | 11 | Executive_Sales_Analytics.twbx |
| 2 | Custom SQL: Regional_Budget_SQL | snowflake | 1 | 2 | Executive_Sales_Analytics.twbx |

### Files Ranked by Usage & Complexity

| File | Format | Usage Tier | Total Views | Last Opened | Complexity | Calcs | LODs | Custom SQL |
| --- | --- | --- | ---: | --- | ---: | ---: | ---: | ---: |
| Executive_Sales_Analytics | TWBX | Offline (No Postgres Telemetry) | Offline | Offline / Never | 49 | 9 | 2 | 1 |

## Portfolio Totals

| Metric | Count |
| --- | ---: |
| Workbooks / Data Sources / Workflows | 1 |
| Data Sources | 2 |
| Custom SQL Queries | 1 |
| Raw Fields | 13 |
| Calculated Fields | 9 |
| Unused Calculated Fields | 1 |
| Parameters | 3 |
| Worksheets | 3 |
| Dashboards | 1 |
| Prep Workflow Steps | 0 |

---

## Executive_Sales_Analytics (`Executive_Sales_Analytics.twbx`)

Format: `TWBX` | Version: `18.1` | Worksheets: 3 | Dashboards: 1 | Workflow Steps: 0

### Data Sources

| Data Source | Connection | Server / File | Database | Extract | Tables |
| --- | --- | --- | --- | --- | --- |
| Retail Orders (Embedded CSV) | textscan | sales_orders.csv | - | Yes | sales_orders#csv |
| Regional Budget Targets (Custom SQL) | snowflake | finance.eu-west-2.snowflakecomputing.com | ANALYTICS_DW | No | - |

### Custom SQL

#### Regional Budget Targets (Custom SQL): Regional_Budget_SQL
```sql
SELECT
  b.region,
  b.fiscal_quarter,
  b.category,
  SUM(b.target_revenue) AS target_revenue,
  AVG(b.target_margin_pct) AS target_margin_pct
FROM ANALYTICS_DW.FINANCE.REGIONAL_BUDGETS b
WHERE b.fiscal_year = 2025
GROUP BY 1, 2, 3
```

### Parameters

| Name | Data Type | Current Value | Domain | Used In |
| --- | --- | --- | --- | --- |
| Target Profit Margin | real | 0.20 | range | Performance Summary Table, Margin & Cumulative Profit Trend, Executive Commercial Performance |
| Metric Selector | string | Sales | list | Performance Summary Table, Executive Commercial Performance |
| Top N Customers | integer | 10 | range | Top Customers Leaderboard |

### Calculated Fields

#### Profit Margin % (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 2 worksheet(s)/step(s)
- **Tableau Comment**: Aggregated net profit divided by gross sales with zero-division protection.

```sql
SUM([Profit]) / NULLIF(SUM([Sales]), 0)
```

#### Selected KPI Value (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)/step(s)

```sql
CASE [Parameters].[Metric Selector]
WHEN "Sales" THEN SUM([Sales])
WHEN "Profit" THEN SUM([Profit])
WHEN "Margin" THEN [Profit Margin %]
WHEN "Orders" THEN COUNTD([Order ID])
END
```

#### Meets Margin Target (Retail Orders (Embedded CSV))
- **Type**: string · **Role**: dimension · **Status**: Used in 2 worksheet(s)/step(s)

```sql
IF [Profit Margin %] >= [Parameters].[Target Profit Margin] THEN "Above Target" ELSE "Below Target" END
```

#### Regional Revenue Share (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)/step(s)
- **LOD**: FIXED

```sql
SUM([Sales]) / SUM({FIXED : SUM([Sales])})
```

#### Customer Lifetime Spend (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)/step(s)
- **LOD**: FIXED

```sql
{FIXED [Customer Name] : SUM([Sales])}
```

#### Running Profit Total (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)/step(s)
- **Table Calculation**: Yes

```sql
RUNNING_SUM(SUM([Profit]))
```

#### MoM Margin Variance (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)/step(s)
- **Table Calculation**: Yes

```sql
[Profit Margin %] - LOOKUP([Profit Margin %], -1)
```

#### Legacy Discount Tier (Unused) (Retail Orders (Embedded CSV))
- **Type**: string · **Role**: dimension · **Status**: Unused

```sql
IF [Discount] > 0.2 THEN "Heavy" ELSE "Standard" END
```

#### Budget Attainment % (Regional Budget Targets (Custom SQL))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)/step(s)

```sql
SUM([federated.orders_embedded].[Sales]) / NULLIF(SUM([Target Revenue]), 0)
```
