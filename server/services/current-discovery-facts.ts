import { getPool, query_with_diagnostics } from "../db";
import { kept_answer } from "./kept-answer";
import { shown_name, shown_name_sql, shown_text, shown_text_sql } from "./shown-entry";

export type CurrentDiscoveryFactInput = {
  query?: string;
  category?: string;
  jurisdiction?: string;
  limit?: number;
  offset?: number;
};

function clamp(value: unknown, minimum: number, maximum: number, fallback: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(parsed)));
}

function dateHash(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash);
}

const verifiedStatusSql =
  "lower(trim(coalesce(verification_status,''))) like 'verified%'";
const displayPrioritySql = `case
  when ${verifiedStatusSql} then 100
  when website is not null or phone is not null then 70
  else 40
end`;

// A discovery fact carries a verifiable claim — an amount, a percentage, a
// bounded duration, or an eligibility/right verb — in its title or body. A
// row without one is a resource listing (an office, a program entry), which
// belongs to the Resource Directory, not the Did You Know rotation. The
// predicate is deterministic content shape, never a judgment call.
const claimSignalSql = `(
  coalesce(title,'') || ' ' || coalesce(body,'')
) ~* '(\\$[0-9]|[0-9]+\\s*%|\\b[0-9]+\\s*(day|days|week|weeks|month|months|year|years|hour|hours)\\b|\\b(eligible|eligibility|qualify|qualifies|entitled|deadline|covers|pays|free of charge|no cost)\\b)'`;
const UNCATEGORIZED = "uncategorized";
const CATEGORY_SQL = `coalesce(nullif(category,''),'${UNCATEGORIZED}')`;
const factKindSql = `case when ${claimSignalSql} then 'discovery_fact' else 'resource_listing' end`;

/** Follow the existing office identity; never infer a resource-to-office relationship. */
export async function connect_discovery_office_records<T extends Record<string, any>>(
  records: T[],
  pool: Pick<ReturnType<typeof getPool>, 'query'>,
) {
  const office_ids = [...new Set(records
    .filter(record => record.source_lane === 'gov_offices' && /^gof_[a-f0-9]{16,32}$/i.test(record.source_id ?? ''))
    .map(record => String(record.source_id)))];
  const offices = office_ids.length ? (await pool.query(`
    select office_id, source_id, source_hash8, provenance, agency_key, office_type, city
      from public.gov_offices
     where office_id = any($1::text[])
       and superseded_by is null
     order by office_id
  `, [office_ids])).rows : [];
  const by_id = new Map(offices.map(office => [office.office_id, office]));
  return records.map(record => {
    const office = record.source_lane === 'gov_offices' ? by_id.get(record.source_id) : undefined;
    return {
      ...record,
      ...(typeof record.title === 'string' ? { title: shown_name(record.title, office) } : {}),
      ...(typeof record.body === 'string' ? { body: shown_text(record.body) } : {}),
      ...(typeof record.phone === 'string' ? { phone: shown_text(record.phone) } : {}),
      record_link: office ? {
        record_type: 'government_office' as const,
        record_id: office.office_id as string,
        source_table: 'gov_offices' as const,
        href: `/resource/${encodeURIComponent(office.office_id)}`,
        link_basis: 'exact_source_lane_and_office_id' as const,
        locator_source_id: office.source_id as string | null,
        source_hash8: office.source_hash8 as string | null,
        provenance: office.provenance as string | null,
      } : null,
      record_link_state: office ? 'available' as const
        : record.source_lane === 'gov_offices' ? 'unresolved_current_office' as const : 'not_applicable' as const,
    };
  });
}

/**
 * The database stops a search itself, a little before this, so a search the page has
 * given up on doesn't go on working.
 */
const SEARCH_LIMIT_MS = 8_000;
/** For the reads that hold nothing a person typed or chose. */
const WHOLE_LIST_LIMIT_MS = 25_000;
const POOL_WAIT_MS = 2_000;
const WHOLE_LIST_KEPT = { fresh_ms: 10 * 60_000, oldest_ms: 60 * 60_000, retry_ms: 15_000 };

// The labels start with "canonical_core_" because query_with_diagnostics gives those
// a limit inside the database, and not only in this server.
function run_search(sql: string, params: unknown[]) {
  return query_with_diagnostics<Record<string, any>>(sql, params, {
    label: "canonical_core_discovery_search",
    pool_acquire_timeout_ms: POOL_WAIT_MS,
    query_timeout_ms: SEARCH_LIMIT_MS,
  });
}

function read_whole_list(label: string, sql: string, params: unknown[] = []) {
  return query_with_diagnostics<Record<string, any>>(sql, params, {
    label: `canonical_core_discovery_${label}`,
    pool_acquire_timeout_ms: POOL_WAIT_MS,
    query_timeout_ms: WHOLE_LIST_LIMIT_MS,
  });
}

/**
 * Adult abuse lines whose stored phone isn't the state's confirmed number. They stay
 * out until the rows are repaired. TEMPORARY: then this list comes out.
 */
export const HELD_BACK_ENTRIES = [
  "26a04d4e-e7c3-d06a-2196-249897e9aea1", // Alabama
  "1462314e-39ed-5a8d-49fb-924a24bfb982", // Delaware
  "1a76b05f-23b9-4aff-1b0f-20d9d84abc0a", // Georgia
  "1e0c5664-013e-ed5d-9804-f1241bf3d7da", // Idaho
  "38800cc3-7769-1b20-edfe-61d1b6376cff", // Mississippi
  "fb0e0364-2084-5f57-ee92-d249b4c35893", // Montana
  "a5d531b7-3185-a0ec-8379-4f137591bbec", // North Carolina
  "5cca3e52-4985-559b-c2cf-9c70a428465c", // New Jersey
  "4126aa97-b58a-640a-520d-e6cdb460cb41", // Ohio
  "2025a876-9891-a0b5-c3c1-7ac09e4814f8", // Rhode Island
  "3cdf8877-6f07-fb28-17b9-cd8dc2902ca6", // South Carolina
  "f871f4d0-dabd-cd7c-b78e-3dfcb6aa1f22", // Wisconsin
] as const;

const SHOWN_ENTRIES = `coalesce(title,'') <> ''
  and not (source_lane = 'luminari_resource_entities' and source_id in (${HELD_BACK_ENTRIES.map(id => `'${id}'`).join(",")}))`;

function page_sql(where: string[], limit_param: string, offset_param: string) {
  return `
      select fact_id,fact_type,${factKindSql} as fact_kind,title,body,category,
             jurisdiction_code,jurisdiction_raw,
             phone,website,source_lane,source_id,verification_status,
             ${displayPrioritySql} as display_priority,metadata,
             count(*) over()::int as filtered_total
       from public.v_lighthouse_did_you_know_candidates_v1
       where ${where.join(" and ")}
       order by display_priority desc nulls last,
         case when ${claimSignalSql} then 0 else 1 end,title,fact_id
       limit ${limit_param} offset ${offset_param}
    `;
}

const DEFAULT_PAGE_SIZE = 60;
/** What everyone sees on opening the page, before any search. */
const read_opening_page = kept_answer(
  () => read_whole_list("opening_page", page_sql([SHOWN_ENTRIES], "$1", "$2"), [DEFAULT_PAGE_SIZE, 0]),
  WHOLE_LIST_KEPT,
);

export async function readCurrentDiscoveryFacts(input: CurrentDiscoveryFactInput = {}) {
  const limit = clamp(input.limit, 1, 100, DEFAULT_PAGE_SIZE);
  const offset = clamp(input.offset, 0, 100_000, 0);
  const query = input.query?.trim() || null;
  const category = input.category?.trim() || null;
  const jurisdiction = input.jurisdiction?.trim().toUpperCase() || null;

  const params: unknown[] = [];
  const where: string[] = [SHOWN_ENTRIES];
  if (query) {
    params.push(`%${query}%`);
    const p = `$${params.length}`;
    // The shown title and words, so a search never finds what the page doesn't show.
    const fields = [shown_name_sql("title"), shown_text_sql("body"), "category", "source_lane"];
    // A code has two letters, so a longer word can't match one, and working out every row's code is slow.
    if (query.length <= 2) fields.push("jurisdiction_code");
    where.push(`(${fields.map(field => `coalesce(${field},'') ilike ${p}`).join(" or ")})`);
  }
  if (category) {
    params.push(category);
    where.push(`${category === UNCATEGORIZED ? CATEGORY_SQL : "category"} = $${params.length}`);
  }
  if (jurisdiction) {
    params.push(jurisdiction);
    where.push(`upper(coalesce(jurisdiction_code,'')) = $${params.length}`);
  }
  const is_whole_list = params.length === 0;
  params.push(limit, offset);
  const sql = page_sql(where, `$${params.length - 1}`, `$${params.length}`);
  const pageResult = !is_whole_list ? await run_search(sql, params)
    : offset === 0 && limit === DEFAULT_PAGE_SIZE ? await read_opening_page()
    : await read_whole_list("whole_list", sql, params);

  const items = await connect_discovery_office_records(
    pageResult.rows.map(({ filtered_total: _filteredTotal, ...row }) => row), getPool(),
  );
  const today = new Date().toISOString().slice(0, 10);
  // The daily spotlight rotates only through discovery facts — never office
  // listings. Falls back to the full window if none are present.
  const factPool = items.filter((item) => item.fact_kind === "discovery_fact");
  const dailyPool = factPool.length > 0 ? factPool : items;
  const daily = dailyPool.length > 0 ? dailyPool[dateHash(today) % dailyPool.length] : null;

  return {
    contract: "lighthouse_current_discovery_facts_v1",
    total: Number(pageResult.rows[0]?.filtered_total ?? 0),
    limit,
    offset,
    window_only: true,
    items,
    daily,
    filters: { query, category, jurisdiction },
  };
}

/** One read gives the categories and, added up, the totals for the whole list. */
export const read_discovery_overview = kept_answer(async () => {
  const { rows } = await read_whole_list("overview", `
      select ${CATEGORY_SQL} as category,
             count(*)::int as count,
             count(*) filter(where ${verifiedStatusSql})::int as verified,
             count(*) filter(where ${claimSignalSql})::int as discovery_facts,
             count(*) filter(where phone is not null)::int as with_phone,
             count(*) filter(where website is not null)::int as with_website,
             array_agg(distinct coalesce(jurisdiction_code,jurisdiction_raw)) as jurisdictions,
             array_agg(distinct source_lane) as source_lanes
        from public.v_lighthouse_did_you_know_candidates_v1
       where ${SHOWN_ENTRIES}
       group by 1
       order by count desc,category
    `);
  const sum = (field: string) => rows.reduce((total, row) => total + Number(row[field] ?? 0), 0);
  const distinct = (field: string) =>
    new Set(rows.flatMap(row => row[field] ?? []).filter(value => value !== null)).size;
  const total = sum("count");
  const discovery_facts = sum("discovery_facts");
  return {
    categories: rows.map(row => ({ category: String(row.category), count: Number(row.count) })),
    summary: {
      total,
      verified: sum("verified"),
      discovery_facts,
      resource_listings: total - discovery_facts,
      with_phone: sum("with_phone"),
      with_website: sum("with_website"),
      jurisdictions: distinct("jurisdictions"),
      source_lanes: distinct("source_lanes"),
    },
  };
}, WHOLE_LIST_KEPT);
