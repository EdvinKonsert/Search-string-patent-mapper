/**
 * Lens.org Patent Search API client
 * Docs: https://docs.api.lens.org/patent.html
 */

export interface PatentSearchParams {
  company: string;
  cpcClasses?: string[];
  keywords?: string[];
}

export interface LensSearchResult {
  total: { value: number; relation: string };
  data?: object[];
}

/**
 * Build a Lens.org boolean query for company + technology filters.
 */
function buildQuery(
  company: string,
  cpcClasses?: string[],
  keywords?: string[]
): object {
  const mustClauses: object[] = [
    // Company filter: match applicant or assignee name
    {
      bool: {
        should: [
          { match_phrase: { "applicant.name": company } },
          { match_phrase: { "assignee.name": company } },
        ],
        minimum_should_match: 1,
      },
    },
  ];

  const hasCpc = cpcClasses && cpcClasses.length > 0;
  const hasKeywords = keywords && keywords.length > 0;

  if (hasCpc && hasKeywords) {
    // Hybrid: must match CPC AND keywords
    mustClauses.push({
      bool: {
        must: [
          {
            bool: {
              should: cpcClasses!.map((cpc) => ({
                wildcard: {
                  "class_cpc.symbol": `${cpc.toUpperCase()}*`,
                },
              })),
              minimum_should_match: 1,
            },
          },
          {
            bool: {
              should: keywords!.map((kw) => ({
                multi_match: {
                  query: kw,
                  fields: ["title", "abstract.text", "claim.text"],
                  type: "phrase",
                },
              })),
              minimum_should_match: 1,
            },
          },
        ],
      },
    });
  } else if (hasCpc) {
    // CPC only
    mustClauses.push({
      bool: {
        should: cpcClasses!.map((cpc) => ({
          wildcard: {
            "class_cpc.symbol": `${cpc.toUpperCase()}*`,
          },
        })),
        minimum_should_match: 1,
      },
    });
  } else if (hasKeywords) {
    // Keywords only
    mustClauses.push({
      bool: {
        should: keywords!.map((kw) => ({
          multi_match: {
            query: kw,
            fields: ["title", "abstract.text", "claim.text"],
          },
        })),
        minimum_should_match: 1,
      },
    });
  }

  return {
    query: {
      bool: {
        must: mustClauses,
      },
    },
    size: 0,
    include: [],
  };
}

/**
 * Search Lens.org for patents by company and technology criteria.
 * Returns the total patent count.
 */
export async function searchPatents(
  company: string,
  cpcClasses?: string[],
  keywords?: string[]
): Promise<number> {
  const apiToken = process.env.LENS_API_TOKEN;
  if (!apiToken) {
    throw new Error("LENS_API_TOKEN environment variable is not set");
  }

  const query = buildQuery(company, cpcClasses, keywords);

  const response = await fetch("https://api.lens.org/patent/search", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(query),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Lens.org API error ${response.status}: ${errorText.slice(0, 200)}`
    );
  }

  const data: LensSearchResult = await response.json();
  return data.total?.value ?? 0;
}

/**
 * Build a human-readable description of the search that was performed.
 */
export function describeSearch(
  cpcClasses?: string[],
  keywords?: string[]
): string {
  const parts: string[] = [];
  if (cpcClasses && cpcClasses.length > 0) {
    parts.push(`CPC: ${cpcClasses.join(", ")}`);
  }
  if (keywords && keywords.length > 0) {
    parts.push(`Keywords: ${keywords.join(", ")}`);
  }
  return parts.length > 0 ? parts.join(" + ") : "No filters";
}
