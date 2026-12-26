// Read-only, one bounded page of existing source bindings. No provider transport,
// engine invocation, queue admission, or production receipt mutation.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{64}$/i;
const positiveId = v => typeof v === "string" && /^[1-9][0-9]*$/.test(v);
const validHash = v => typeof v === "string" && SHA.test(v);
const nonempty = v => typeof v === "string" && v.length > 0;
const sameHash = (a,b) => validHash(a) && validHash(b) && a.toLowerCase() === b.toLowerCase();
const https = v => typeof v === "string" && v.startsWith("https://");

export const PAGE_SQL = `
select v.bill_version_id::text as version_id, v.genome_bill_id::text as genome_bill_id,
       v.source_document_key as source_key, v.source_bill_id::text as bill_id, v.document_family as family,
       v.predecessor_bill_version_id::text as predecessor_version_id,
       v.base_bill_version_id::text as base_version_id,
       v.provider_sequence, v.stage_rank, v.version_fingerprint,
       v.rosetta_source_document_id::text as doc_id,
       v.receipt_json->>'source_document_id' as receipt_doc_id,
       v.receipt_json->>'docket_source_document_key' as receipt_source_key,
       v.receipt_json->>'source_content_hash' as content_hash,
       v.receipt_json->>'source_byte_hash' as byte_hash,
       v.receipt_json->>'rosetta_source_content_id' as content_id,
       v.receipt_json->>'rosetta_source_identity_hash' as identity_hash,
       v.receipt_json->>'source_version' as source_version,
       v.receipt_json->>'source_url' as source_url,
       v.receipt_json->>'provider_document_id' as receipt_provider_id,
       v.receipt_json->>'provider_hash' as receipt_provider_hash,
       d.source_document_key as docket_key, d.source_bill_id::text as docket_bill_id,
       d.document_family as docket_family, d.provider_document_id::text as provider_id,
       d.provider_hash, d.provider_size::text as provider_size,
       d.source_url as official_url, d.provider_url,
       d.predecessor_source_document_key, d.base_source_document_key
  from public.civic_genome_bill_version v
  left join public.docket_bill_source_document d on d.source_document_key = v.source_document_key
 where v.processing_state = 'source_ingested'
   and v.bill_version_id > $1::uuid
 order by v.bill_version_id
 limit $2::integer`;

// The exact key + content hash index and the source-document index already
// exist in the Rosetta catalog. Limit two distinguishes unique from ambiguous.
export const MATCH_SQL = `
select e.version_id, c.source_content_id::text as content_id,
       c.source_document_id::text as doc_id, c.source_content_hash as content_hash,
       c.source_byte_hash as byte_hash, c.source_identity_hash as identity_hash,
       c.source_version, c.source_url,
       c.source_metadata->>'docket_source_document_key' as source_key,
       c.source_metadata->>'docket_document_family' as family,
       c.source_metadata->>'docket_provider_document_id' as provider_id,
       c.source_metadata->>'docket_official_source_url' as official_url,
       c.source_metadata->>'docket_provider_url' as provider_url,
       c.source_metadata->>'source_fetch_mode' as fetch_mode,
       c.source_metadata->>'provider_copy_locator_url' as provider_copy_locator,
       c.source_metadata->'provider_copy_hash_verified' as provider_copy_hash_verified,
       c.source_metadata->'provider_copy_size_verified' as provider_copy_size_verified,
       c.source_metadata->'provider_copy_fallback_used' as provider_copy_fallback_used,
       c.source_metadata->>'provider_copy_api_document_id' as provider_copy_api_document_id,
       c.source_metadata->>'docket_provider_hash' as provider_hash,
       c.source_metadata->>'docket_provider_size' as provider_size,
       c.source_metadata->>'extraction_text_byte_hash' as extraction_byte_hash
  from jsonb_to_recordset($1::jsonb)
       as e(version_id text,source_key text,doc_id bigint,content_hash text,byte_hash text)
  cross join lateral (
    select s.* from public.source_document_content s
     where s.source_document_id=e.doc_id
       and s.source_metadata->>'docket_source_document_key'=e.source_key
       and s.source_content_hash=e.content_hash
       and s.source_byte_hash=e.byte_hash
     order by s.source_content_id limit 2
  ) c
 order by e.version_id,c.source_content_id`;

export function validate_expected(e) {
  if (!UUID.test(e.version_id ?? "") || !positiveId(e.doc_id)
      || !validHash(e.content_hash) || !validHash(e.byte_hash)
      || !nonempty(e.source_key) || !nonempty(e.source_version)
      || !https(e.source_url)) return "incomplete_source_receipt";
  if (e.content_id != null && !UUID.test(e.content_id)) return "invalid_existing_content_id";
  if (e.identity_hash != null && !validHash(e.identity_hash)) return "invalid_existing_identity_hash";
  if (!e.docket_key) return "docket_source_missing";
  if (e.source_key !== e.docket_key || e.source_key !== e.receipt_source_key
      || e.doc_id !== e.receipt_doc_id || e.bill_id !== e.docket_bill_id
      || e.family !== e.docket_family || !positiveId(e.provider_id)
      || e.provider_id !== e.receipt_provider_id
      || !nonempty(e.provider_hash) || e.provider_hash !== e.receipt_provider_hash
      || !https(e.official_url)
      || (e.source_url !== e.official_url && e.source_url !== e.provider_url)) {
    return "docket_or_receipt_disagreement";
  }
  return null;
}

export function classify_binding(e, matches) {
  const result = {
    version_id:e.version_id, genome_bill_id:e.genome_bill_id, source_key:e.source_key,
    family:e.family, bill_id:e.bill_id, provider_id:e.provider_id,
    predecessor_version_id:e.predecessor_version_id, base_version_id:e.base_version_id,
    predecessor_source_document_key:e.predecessor_source_document_key,
    base_source_document_key:e.base_source_document_key,
    stage_rank:e.stage_rank, provider_sequence:e.provider_sequence, version_fingerprint:e.version_fingerprint,
    doc_id:e.doc_id, byte_hash:e.byte_hash, content_hash:e.content_hash,
    source_version:e.source_version, official_url:e.official_url,
    recorded_source_url:e.source_url, recorded_content_id:e.content_id,
    observed_content_id:null, observed_identity_hash:null, observed_source_url:null,
    authority:"source_metadata_observation_only", admission_authorized:false,
  };
  const reject = reason => ({...result,status:"held",reason});
  const invalid = validate_expected(e);
  if (invalid) return reject(invalid);
  if (matches.length === 0) return reject("exact_preserved_source_not_found");
  if (matches.length !== 1) return reject("ambiguous_preserved_source");
  const c = matches[0];
  if (!UUID.test(c.content_id ?? "") || !validHash(c.identity_hash)
      || c.doc_id !== e.doc_id || c.source_key !== e.source_key
      || !sameHash(c.content_hash,e.content_hash) || !sameHash(c.byte_hash,e.byte_hash)
      || c.source_version !== e.source_version || c.family !== e.family
      || c.provider_id !== e.provider_id
      || (e.content_id != null && e.content_id.toLowerCase() !== c.content_id.toLowerCase())
      || (e.identity_hash != null && !sameHash(e.identity_hash,c.identity_hash))) {
    return reject("preserved_source_identity_disagreement");
  }
  const observed = {...result,observed_content_id:c.content_id,
    observed_identity_hash:c.identity_hash,observed_source_url:c.source_url};
  if (c.source_url === e.official_url && e.source_url === e.official_url
      && c.fetch_mode !== "provider_copy_fallback") {
    return {...observed,status:"exact_metadata_match",reason:null};
  }
  // Two different locators are legitimate only with recorded exact-copy evidence;
  // these flags are retrieved historical metadata, not new byte authentication.
  if (c.fetch_mode === "provider_copy_fallback" && c.provider_copy_fallback_used === true
      && c.provider_copy_hash_verified === true && c.provider_copy_size_verified === true
      && c.official_url === e.official_url && https(e.provider_url)
      && c.provider_url === e.provider_url && c.source_url === e.provider_url
      && c.provider_copy_locator === e.provider_url && c.provider_copy_api_document_id === e.provider_id
      && c.provider_hash === e.provider_hash && positiveId(e.provider_size)
      && c.provider_size === e.provider_size && sameHash(c.extraction_byte_hash,e.byte_hash)) {
    return {...observed,status:"recorded_verified_provider_copy",reason:null};
  }
  return {...observed,status:"held",reason:"source_locator_provenance_unverified"};
}

export function make_report(expected, matches, cursor, limit) {
  const byVersion = new Map();
  for (const m of matches) {
    const rows = byVersion.get(m.version_id) ?? [];
    rows.push(m); byVersion.set(m.version_id, rows);
  }
  const items = expected.map(e => classify_binding(e,byVersion.get(e.version_id) ?? []));
  const counts = {};
  for (const item of items) counts[item.status] = (counts[item.status] ?? 0) + 1;
  return {
    contract:"archive-source-binding-reconciliation-v1",
    authority:"read_only_metadata_reconciliation",
    distributed_snapshot:false,
    corpus_complete:false,
    after:cursor, limit, examined:items.length,
    next_cursor:items.length === limit ? items.at(-1).version_id : null,
    counts, items,
    item_manifest_sha256:createHash("sha256").update(JSON.stringify(items)).digest("hex"),
    admission_authorized:false, paid_provider_calls:0,
  };
}

export function parse_args(args) {
  let cursor = "00000000-0000-0000-0000-000000000000";
  let limit = 200;
  const seen = new Set();
  for (let i=0;i<args.length;i+=2) {
    const key=args[i], value=args[i+1];
    if (seen.has(key) || value===undefined) throw new Error("invalid_arguments");
    seen.add(key);
    if (key==="--after" && UUID.test(value)) cursor=value;
    else if (key==="--limit" && /^\d+$/.test(value) && Number(value)>=1 && Number(value)<=200) limit=Number(value);
    else throw new Error("invalid_arguments");
  }
  return {cursor,limit};
}

async function read_only(client, query, params) {
  await client.connect();
  try {
    await client.query("begin isolation level repeatable read read only");
    await client.query("set local statement_timeout='10s'");
    await client.query("set local lock_timeout='1s'");
    const result=await client.query(query,params);
    await client.query("rollback");
    return result.rows;
  } finally { await client.end(); }
}

async function main() {
  const {cursor,limit}=parse_args(process.argv.slice(2));
  const lighthouse=process.env.LIGHTHOUSE_SOURCE_AUDIT_DATABASE_URL;
  const rosetta=process.env.ROSETTA_SOURCE_AUDIT_DATABASE_URL;
  if (!lighthouse || !rosetta) throw new Error("read_only_database_connections_required");
  const {Client}=await import("pg");
  const expected=await read_only(new Client({connectionString:lighthouse,connectionTimeoutMillis:5000}),PAGE_SQL,[cursor,limit]);
  const valid=expected.filter(e=>validate_expected(e)===null).map(e=>({
    version_id:e.version_id,source_key:e.source_key,doc_id:e.doc_id,
    content_hash:e.content_hash,byte_hash:e.byte_hash,
  }));
  const matches=valid.length ? await read_only(new Client({connectionString:rosetta,connectionTimeoutMillis:5000}),MATCH_SQL,[JSON.stringify(valid)]) : [];
  const report=make_report(expected,matches,cursor,limit);
  process.stdout.write(JSON.stringify({...report,observed_at:new Date().toISOString()},null,2)+"\n");
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => { console.error("source_binding_reconciliation_failed; no admission or writes attempted"); process.exitCode=1; });
}
