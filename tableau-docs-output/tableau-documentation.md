# Tableau Consolidated Documentation Report

Generated: 2026-12-02T17:39:57.625Z

## Portfolio Summary

| Metric | Count |
| --- | ---: |
| Workbooks / Data Source Files | 1 |
| Data Sources | 2 |
| Custom SQL Queries | 1 |
| Raw Fields | 13 |
| Calculated Fields | 9 |
| Unused Calculated Fields | 1 |
| Parameters | 3 |
| Worksheets | 3 |
| Dashboards | 1 |

---

## Executive_Sales_Analytics (`Executive_Sales_Analytics.twbx`)

Format: `TWBX` | Tableau Version: `18.1` | Worksheets: 3 | Dashboards: 1

### Data Sources

| Data Source | Connection | Server / File | Database | Extract | Tables |
| --- | --- | --- | --- | --- | --- |
| Retail Orders (Embedded CSV) | textscan | sales_orders.csv | - | Yes | sales_orders#csv |
| Regional Budget Targets (Custom SQL) | snowflake | finance.eu-west-2.snowflakecomputing.com | ANALYTICS_DW | No | - |

### Custom SQL

#### Regional Budget Targets (Custom SQL) — Regional_Budget_SQL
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
- **Type**: real · **Role**: measure · **Status**: Used in 2 worksheet(s)
- **Tableau Comment**: Aggregated net profit divided by gross sales with zero-division protection.

```sql
SUM([Profit]) / NULLIF(SUM([Sales]), 0)
```

#### Selected KPI Value (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)

```sql
CASE [Parameters].[Metric Selector]
WHEN "Sales" THEN SUM([Sales])
WHEN "Profit" THEN SUM([Profit])
WHEN "Margin" THEN [Profit Margin %]
WHEN "Orders" THEN COUNTD([Order ID])
END
```

#### Meets Margin Target (Retail Orders (Embedded CSV))
- **Type**: string · **Role**: dimension · **Status**: Used in 2 worksheet(s)

```sql
IF [Profit Margin %] >= [Parameters].[Target Profit Margin] THEN "Above Target" ELSE "Below Target" END
```

#### Regional Revenue Share (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)
- **LOD**: FIXED

```sql
SUM([Sales]) / SUM({FIXED : SUM([Sales])})
```

#### Customer Lifetime Spend (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)
- **LOD**: FIXED

```sql
{FIXED [Customer Name] : SUM([Sales])}
```

#### Running Profit Total (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)
- **Table Calculation**: Yes

```sql
RUNNING_SUM(SUM([Profit]))
```

#### MoM Margin Variance (Retail Orders (Embedded CSV))
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)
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
- **Type**: real · **Role**: measure · **Status**: Used in 1 worksheet(s)

```sql
SUM([federated.orders_embedded].[Sales]) / NULLIF(SUM([Target Revenue]), 0)
```
