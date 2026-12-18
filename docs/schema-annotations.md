# Schema annotations

Field-usage notes for the two MySQL tables, based on how this project's code reads them. Only fields the code uses are listed.

## rets_property (active MLS listings)

| Field | What it holds | Used by | How |
| --- | --- | --- | --- |
| `L_ListingID` | Listing ID (a few IDs repeat) | semantic-search, recommendation | Key of the embeddings index (one line per ID in `ids.txt`); duplicates skipped when embedding; recommendation looks up the target listing by it |
| `L_Status` | Listing status | property-search, semantic-search, recommendation | Only `Active` rows are searched, embedded or recommended |
| `L_Address`, `L_City` | Street address, city | every listing skill | `L_City = ?` exact-match filter; both shown on cards; recommendation also accepts "address, city"; same city adds 15 similarity points |
| `L_SystemPrice` | List price | every listing skill | `<= ?` budget filter; results sorted lowest first; part of the embedded text; price closeness gives up to 20 similarity points; compared with sold comps |
| `L_Keyword2` | Bedrooms (generic name, holds beds) | property-search, semantic-search, recommendation | `>= ?` beds filter; same bed count adds 15 similarity points |
| `LM_Dec_3` | Bathrooms (decimal, e.g. 2.5) | property-search, semantic-search, recommendation | `>= ?` baths filter; shown on cards |
| `LM_Int2_3` | Living area in sqft | property-search, semantic-search, recommendation | `>= ?` sqft filter; sqft closeness gives up to 10 similarity points; sets the ±20% comp window; must be above 0 to be recommended |
| `L_Type_` | Property type (e.g. Condominium) | property-search, semantic-search | `= ?` type filter; part of the embedded text |
| `L_Remarks` | Agent's free-text description | semantic-search, recommendation | Main text behind the embeddings (40% of the recommendation score); a short excerpt is shown in results |
| `YearBuilt` | Year built | semantic-search | Part of the embedded text |
| `DaysOnMarket` | Days listed | property-search, recommendation | Shown on cards |
| `PoolPrivateYN`, `ViewYN` | Has a private pool or a view (`True`/`False`) | property-search | Set to `True` when the message mentions a pool or a view |
| `L_DisplayId`, `L_Zip`, `AssociationFee`, `FireplaceYN`, `PhotoCount`, `LMD_MP_Latitude`, `LMD_MP_Longitude`, `LA1_UserFirstName`, `LA1_UserLastName`, `LO1_OrganizationName` | MLS number, zip, HOA fee, fireplace, photo count, coordinates, listing agent and office | property-search | Selected with each result but not filtered on yet |

## california_sold (closed transactions, 2021–2025)

| Field | What it holds | Used by | How |
| --- | --- | --- | --- |
| `City` | City (note: not `L_City`) | market-stats, recommendation, property-search | `City = ?` exact-match filter |
| `PropertyType` | Property type | market-stats, recommendation, property-search | Always `= 'Residential'` |
| `CloseDate` | Closing date | market-stats, recommendation, property-search | Last 12 months for market stats, last 6 months for comps; grouped by month for the price trend |
| `ClosePrice` | Final sale price | market-stats, recommendation, property-search | Average and median price (median in pandas, since MySQL has none); monthly trend; price per sqft |
| `ListPrice` | List price at sale | market-stats | List-to-close ratio = `ClosePrice / NULLIF(ListPrice, 0)` |
| `LivingArea` | Living area in sqft | market-stats, recommendation | Price per sqft = `ClosePrice / NULLIF(LivingArea, 0)`; comps limited to ±20% of the listing's sqft |
| `DaysOnMarket` | Days on market before sale | market-stats | Average days on market, overall and by month |
| `OriginalListPrice`, `UnparsedAddress`, `BedroomsTotal`, `BathroomsTotalInteger`, `PropertySubType`, `YearBuilt`, `ListingKey`, `ListAgentFullName`, `ListOfficeName`, `BuyerOfficeName` | Details of each sale | property-search (`--sold`) | Shown on sold-comp cards |

## Things to watch for

* The same idea has different names in the two tables: `L_City` / `City`, `L_SystemPrice` / `ClosePrice`, `LM_Int2_3` / `LivingArea`, `L_Keyword2` / `BedroomsTotal`.
* mysql2 returns DECIMAL columns as strings, so prices are converted to numbers before formatting.
* `LivingArea` and `ListPrice` can be 0, so every division uses `NULLIF(..., 0)`.
* `L_ListingID` is not unique, so the embedding script keeps one row per ID.
* Every query returns at most 50 rows (Week 11 safety rule).
