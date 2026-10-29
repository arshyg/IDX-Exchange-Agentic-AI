import os
import sys

import pandas as pd
from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import URL

load_dotenv()

engine = create_engine(URL.create(
    "mysql+mysqlconnector",
    username=os.getenv("MYSQL_USER"),
    password=os.getenv("MYSQL_PASSWORD"),
    host=os.getenv("MYSQL_HOST"),
    database=os.getenv("MYSQL_DATABASE"),
))


# City market summary (handbook SQL, filtered to one city)
def get_city_summary(city: str):
    query = """
        SELECT
          City,
          COUNT(*)                                               AS sold_count,
          ROUND(AVG(ClosePrice), 0)                              AS avg_close_price,
          ROUND(AVG(ClosePrice / NULLIF(LivingArea,0)),0)        AS avg_price_per_sqft,
          ROUND(AVG(DaysOnMarket), 1)                            AS avg_dom,
          ROUND(AVG(ClosePrice / NULLIF(ListPrice,0)) * 100, 1)  AS list_to_close_pct
        FROM california_sold
        WHERE PropertyType = 'Residential'
          AND CloseDate >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
          AND LivingArea > 0
          AND City = %s
        GROUP BY City
    """
    return pd.read_sql(query, engine, params=(city,))


# Median close price (MySQL has no MEDIAN function, so pandas computes it)
def get_median_price(city: str, months: int = 12):
    query = """
        SELECT ClosePrice
        FROM california_sold
        WHERE City = %s
          AND PropertyType = 'Residential'
          AND CloseDate >= DATE_SUB(CURDATE(), INTERVAL %s MONTH)
    """
    df = pd.read_sql(query, engine, params=(city, months))
    return df["ClosePrice"].median()


# Monthly price trend (handbook code)
def get_price_trend(city: str, months: int = 24):
    query = """
        SELECT
            DATE_FORMAT(CloseDate, "%Y-%m") AS month,
            COUNT(*)                        AS sales,
            ROUND(AVG(ClosePrice), 0)       AS avg_price,
            ROUND(AVG(DaysOnMarket), 1)     AS avg_dom
        FROM california_sold
        WHERE City = %s
          AND PropertyType = "Residential"
          AND CloseDate >= DATE_SUB(CURDATE(), INTERVAL %s MONTH)
        GROUP BY DATE_FORMAT(CloseDate, "%Y-%m")
        ORDER BY month
    """
    df = pd.read_sql(query, engine, params=(city, months))
    df["price_change_pct"] = df["avg_price"].pct_change() * 100
    return df


# Combines everything into one readable summary
def market_report(city: str) -> str:
    summary = get_city_summary(city)
    if summary.empty:
        return f"No residential sales found for {city} in the last 12 months."

    s = summary.iloc[0]
    median = get_median_price(city)
    trend = get_price_trend(city, 12)

    first, last = trend.iloc[0], trend.iloc[-1]
    change = (last["avg_price"] - first["avg_price"]) / first["avg_price"] * 100

    lines = [
        f"{s['City']} market (last 12 months, residential)",
        f"Homes sold: {int(s['sold_count'])}",
        f"Median price: ${median:,.0f}",
        f"Average price: ${s['avg_close_price']:,.0f}",
        f"Avg price per sqft: ${s['avg_price_per_sqft']:,.0f}",
        f"Avg days on market: {s['avg_dom']}",
        f"List-to-close: {s['list_to_close_pct']}% of list price",
        f"12-month trend: avg price {'up' if change >= 0 else 'down'} {abs(change):.1f}% "
        f"({first['month']} to {last['month']})",
        "",
        "Month    Sales  Avg price    Avg DOM",
    ]
    for _, r in trend.iterrows():
        lines.append(f"{r['month']}  {int(r['sales']):>5}  ${r['avg_price']:>10,.0f}  {r['avg_dom']:>7}")
    return "\n".join(lines)


# Run from the terminal: python market.py Irvine
if __name__ == "__main__":
    city = " ".join(sys.argv[1:]).strip()
    if not city:
        print("Usage: python market.py <City>")
        sys.exit(1)
    print(market_report(city))