import { test } from "vitest";
import assert from "node:assert/strict";
import { classify_binding, make_report, parse_args, validate_expected, PAGE_SQL, MATCH_SQL } from "./archive-source-binding-reconciliation.mjs";

const sha = "a".repeat(64), bytes = "b".repeat(64), identity = "c".repeat(64);
const version_id = "00000000-0000-4000-8000-000000000001";
const content_id = "00000000-0000-4000-8000-000000000002";
const source_key = "text:20:30";
const official_url = "https://legislature.example.gov/HB1.pdf";
const provider_url = "https://legiscan.com/XX/text/HB1/id/30";
const expected = {
  version_id,genome_bill_id:"00000000-0000-4000-8000-000000000003",
  source_key,bill_id:"20",family:"text",doc_id:"10",receipt_doc_id:"10",
  receipt_source_key:source_key,content_hash:sha,byte_hash:bytes,content_id:null,identity_hash:null,
  source_version:"official-print-v1",source_url:official_url,docket_key:source_key,
  docket_bill_id:"20",docket_family:"text",provider_id:"30",receipt_provider_id:"30",
  provider_hash:"a".repeat(32),receipt_provider_hash:"a".repeat(32),provider_size:"1000",
  official_url,provider_url,
};
const row = {content_id,doc_id:"10",source_key,content_hash:sha,byte_hash:bytes,
  identity_hash:identity,source_version:expected.source_version,source_url:official_url,
  family:"text",provider_id:"30",fetch_mode:"official_source"};
const fallback = {...row,source_url:provider_url,fetch_mode:"provider_copy_fallback",
  provider_copy_fallback_used:true,provider_copy_hash_verified:true,provider_copy_size_verified:true,
  official_url,provider_url,provider_copy_locator:provider_url,provider_copy_api_document_id:"30",
  provider_hash:expected.provider_hash,provider_size:"1000",extraction_byte_hash:bytes};

test("recover exact stored identity without authorizing admission",()=>{
  const out=classify_binding(expected,[row]);
  assert.equal(out.status,"exact_metadata_match");
  assert.equal(out.observed_content_id,content_id);
  assert.equal(out.admission_authorized,false);
  assert.equal(out.recorded_content_id,null);
});
test("matching existing UUID and identity are retained, disagreement held",()=>{
  assert.equal(classify_binding({...expected,content_id,identity_hash:identity},[row]).status,"exact_metadata_match");
  assert.equal(classify_binding({...expected,content_id:version_id},[row]).reason,"preserved_source_identity_disagreement");
  assert.equal(classify_binding({...expected,identity_hash:sha},[row]).reason,"preserved_source_identity_disagreement");
});
test("zero, ambiguous, wrong key, wrong bytes, wrong content and wrong version refuse",()=>{
  assert.equal(classify_binding(expected,[]).reason,"exact_preserved_source_not_found");
  assert.equal(classify_binding(expected,[row,row]).reason,"ambiguous_preserved_source");
  for(const patch of [{source_key:"text:20:31"},{byte_hash:sha},{content_hash:bytes},{source_version:"other"},{doc_id:"11"},{family:"amendment"},{provider_id:"31"}]){
    assert.equal(classify_binding(expected,[{...row,...patch}]).reason,"preserved_source_identity_disagreement");
  }
});
test("no Docket source, mismatched receipt or invalid hash held before lookup",()=>{
  assert.equal(validate_expected({...expected,docket_key:null}),"docket_source_missing");
  assert.equal(validate_expected({...expected,receipt_doc_id:"11"}),"docket_or_receipt_disagreement");
  assert.equal(validate_expected({...expected,receipt_provider_hash:"different"}),"docket_or_receipt_disagreement");
  assert.equal(validate_expected({...expected,content_hash:null}),"incomplete_source_receipt");
});
test("recorded provider copy preserves both locators, with no new authentication claim",()=>{
  const out=classify_binding(expected,[fallback]);
  assert.equal(out.status,"recorded_verified_provider_copy");
  assert.equal(out.official_url,official_url);
  assert.equal(out.observed_source_url,provider_url);
  assert.equal(out.admission_authorized,false);
  assert.equal(out.authority,"source_metadata_observation_only");
});
test("each missing or different fallback proof holds the result",()=>{
  for(const patch of [
    {provider_copy_hash_verified:false},{provider_copy_size_verified:false},
    {provider_copy_fallback_used:false},{provider_copy_api_document_id:"31"},
    {provider_copy_locator:official_url},{provider_hash:"different"},{provider_size:"999"},
    {official_url:"https://wrong.example.gov"},{extraction_byte_hash:sha},
    {fetch_mode:"official_source"},{source_url:"https://wrong.example.gov"}
  ]){
    assert.equal(classify_binding(expected,[{...fallback,...patch}]).reason,"source_locator_provenance_unverified");
  }
});
test("page limits are mandatory and there is no apply or run-all switch",()=>{
  assert.equal(parse_args([]).limit,200);
  assert.deepEqual(parse_args(["--after",version_id,"--limit","1"]),{cursor:version_id,limit:1});
  for(const args of [["--limit","201"],["--limit","0"],["--limit","2.5"],["--after","bad"],["--apply","true"],["--limit","1","--limit","2"]]){
    assert.throws(()=>parse_args(args),/invalid_arguments/);
  }
});
test("same inputs yield same page digest; cursor never means whole corpus complete",()=>{
  const a=make_report([expected],[{...row,version_id}],version_id,1);
  const b=make_report([expected],[{...row,version_id}],version_id,1);
  assert.equal(a.item_manifest_sha256,b.item_manifest_sha256);
  assert.equal(a.next_cursor,version_id);
  assert.equal(a.corpus_complete,false);
  assert.equal(a.distributed_snapshot,false);
  assert.equal(a.admission_authorized,false);
  assert.equal(a.paid_provider_calls,0);
  assert.equal(make_report([],[],version_id,200).next_cursor,null);
});
test("queries read only bounded metadata; source content body not returned",()=>{
  assert.match(PAGE_SQL,/limit \$2::integer/i);
  assert.match(MATCH_SQL,/limit 2/i);
  assert.doesNotMatch(PAGE_SQL+" "+MATCH_SQL,/\b(update|delete|insert|truncate|alter|drop)\b/i);
  assert.doesNotMatch(MATCH_SQL,/source_text/);
});

test("receipt may name the provider locator but never without fallback proof",()=>{
  const providerReceipt={...expected,source_url:provider_url};
  assert.equal(classify_binding(providerReceipt,[fallback]).status,"recorded_verified_provider_copy");
  assert.equal(classify_binding(providerReceipt,[{...fallback,fetch_mode:"official_source"}]).reason,"source_locator_provenance_unverified");
  assert.equal(classify_binding({...expected,source_url:"https://unrelated.example.gov"},[fallback]).reason,"docket_or_receipt_disagreement");
});
