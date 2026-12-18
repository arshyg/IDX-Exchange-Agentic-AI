import { query } from "./db.ts";
import type { PropertyFilters, ListingRow, SoldRow } from "./types.ts";

// Safety rule (Week 11): never return more than 50 rows per query
export const MAX_ROWS = 50;
export const clampLimit = (limit: number) => Math.min(Math.max(1, limit), MAX_ROWS);

export async function searchActiveListings(filters: PropertyFilters, page = 1, limit = 10) {
  limit = clampLimit(limit);
  const offset = (page - 1) * limit;
  let sql = `
    SELECT
      L_ListingID, L_DisplayId, L_Address, L_City, L_Zip,
      L_SystemPrice AS price, L_Keyword2 AS beds, LM_Dec_3 AS baths,
      LM_Int2_3 AS sqft, L_Type_ AS type, L_Status AS status,
      LMD_MP_Latitude AS lat, LMD_MP_Longitude AS lng,
      YearBuilt, AssociationFee, DaysOnMarket,
      PoolPrivateYN, ViewYN, FireplaceYN, PhotoCount,
      LA1_UserFirstName, LA1_UserLastName, LO1_OrganizationName
    FROM rets_property WHERE L_Status = "Active"
  `;
  const params: any[] = [];

  if (filters.city)     { sql += " AND L_City = ?";        params.push(filters.city); }
  if (filters.maxPrice) { sql += " AND L_SystemPrice <= ?"; params.push(filters.maxPrice); }
  if (filters.beds)     { sql += " AND L_Keyword2 >= ?";    params.push(filters.beds); }
  if (filters.baths)    { sql += " AND LM_Dec_3 >= ?";      params.push(filters.baths); }
  if (filters.sqft)     { sql += " AND LM_Int2_3 >= ?";     params.push(filters.sqft); }
  if (filters.type)     { sql += " AND L_Type_ = ?";        params.push(filters.type); }
  // Yes/no columns hold '1' for yes (not 'True'), so any saved pool/view preference means '1'
  if (filters.pool)     { sql += " AND PoolPrivateYN = '1'"; }
  if (filters.hasView)  { sql += " AND ViewYN = '1'"; }

  sql += " ORDER BY L_SystemPrice ASC LIMIT ? OFFSET ?";
  params.push(limit, offset);

  return query<ListingRow>(sql, params);
}

export async function getSoldComps(city: string, months = 12) {
  const sql = `
    SELECT
      ListingKey, UnparsedAddress, City, CloseDate, ClosePrice,
      OriginalListPrice, ListPrice, DaysOnMarket,
      BedroomsTotal, BathroomsTotalInteger, LivingArea,
      PropertyType, PropertySubType, YearBuilt,
      ListAgentFullName, ListOfficeName, BuyerOfficeName
    FROM california_sold
    WHERE City = ?
      AND CloseDate >= DATE_SUB(CURDATE(), INTERVAL ? MONTH)
      AND PropertyType = "Residential"
    ORDER BY CloseDate DESC
    LIMIT 50
  `;
  return query<SoldRow>(sql, [city, months]);
}
