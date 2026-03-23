/**
 * EPO Open Patent Services (OPS) API client
 * Docs: https://developers.epo.org/ops-v3-2/apis
 *
 * Authentication: OAuth 2.0 client credentials flow.
 * Register at https://developers.epo.org to obtain a consumer key and secret.
 *
 * Query language: CQL (Common Query Language)
 * - applicant any "Tesla"        → patents where applicant name contains "Tesla"
 * - cpc = "H01M"                 → patents with CPC class H01M (prefix-matched)
 * - txt any "battery management" → title+abstract contains any of these words
 * - Operators: AND, OR, NOT, ()
 */

const EPO_BASE = "https://ops.epo.org/3.2/rest-services";
const EPO_AUTH_URL = "https://ops.epo.org/3.2/auth/accesstoken";

// Module-level token cache — survives across requests in the same process.
let tokenCache: { value: string; expiresAt: number } | null = null;

async function fetchToken(): Promise<string> {
  // Return cached token if still valid (with 30s buffer)
  if (tokenCache && Date.now() < tokenCache.expiresAt - 30_000) {
    return tokenCache.value;
  }

  const key = process.env.EPO_CONSUMER_KEY;
  const secret = process.env.EPO_CONSUMER_SECRET;
  if (!key || !secret) {
    throw new Error(
      "EPO_CONSUMER_KEY and EPO_CONSUMER_SECRET environment variables must be set. " +
        "Register at https://developers.epo.org to get credentials."
    );
  }

  const credentials = Buffer.from(`${key}:${secret}`).toString("base64");

  const res = await fetch(EPO_AUTH_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`EPO authentication failed ${res.status}: ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  tokenCache = {
    value: data.access_token as string,
    expiresAt: Date.now() + parseInt(data.expires_in ?? "1199", 10) * 1000,
  };
  return tokenCache.value;
}

/**
 * Build an EPO CQL query string.
 *
 * EPO CQL notes:
 * - `cpc = "H01M"` performs prefix matching — returns H01M and all subclasses.
 * - `applicant any "Tesla"` checks if any word in the applicant field matches.
 * - `txt` searches title + abstract combined.
 * - Hybrid: CPC AND keyword clauses are joined with AND.
 */
function buildCQL(
  company: string,
  cpcClasses?: string[],
  keywords?: string[]
): string {
  const parts: string[] = [];

  // Applicant filter — use `any` for partial name matching (handles subsidiaries)
  parts.push(`applicant any "${company}"`);

  // CPC filter: each code prefix-matches its subclasses in EPO OPS
  const hasCpc = cpcClasses && cpcClasses.length > 0;
  const hasKw = keywords && keywords.length > 0;

  if (hasCpc) {
    const cpcExpr =
      cpcClasses!.length === 1
        ? `cpc = "${cpcClasses![0]}"`
        : `(${cpcClasses!.map((c) => `cpc = "${c}"`).join(" OR ")})`;
    parts.push(cpcExpr);
  }

  if (hasKw) {
    // Each keyword is a separate `txt any` clause joined with OR so that a
    // patent matching ANY keyword is included.
    const kwExpr =
      keywords!.length === 1
        ? `txt any "${keywords![0]}"`
        : `(${keywords!.map((k) => `txt any "${k}"`).join(" OR ")})`;
    parts.push(kwExpr);
  }

  return parts.join(" AND ");
}

/**
 * Search EPO OPS for patents filed by a company in a technology area.
 * Returns the total number of matching published patent documents.
 */
export async function searchPatents(
  company: string,
  cpcClasses?: string[],
  keywords?: string[]
): Promise<number> {
  const token = await fetchToken();
  const cql = buildCQL(company, cpcClasses, keywords);

  // Range=1-1 fetches only one result document but still returns the total count.
  const url = `${EPO_BASE}/published-data/search?q=${encodeURIComponent(cql)}&Range=1-1`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });

  // EPO OPS returns HTTP 404 when a search produces zero results.
  if (res.status === 404) return 0;

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`EPO OPS search error ${res.status}: ${text.slice(0, 300)}`);
  }

  const data = await res.json();
  const count =
    data?.["ops:world-patent-data"]?.["ops:biblio-search"]?.[
      "@total-result-count"
    ];
  return parseInt(count ?? "0", 10);
}

/** Human-readable summary of the search parameters used. */
export function describeSearch(
  cpcClasses?: string[],
  keywords?: string[]
): string {
  const parts: string[] = [];
  if (cpcClasses?.length) parts.push(`CPC: ${cpcClasses.join(", ")}`);
  if (keywords?.length) parts.push(`Keywords: ${keywords.join(", ")}`);
  return parts.length > 0 ? parts.join(" + ") : "No filters";
}
