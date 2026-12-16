/**
 * Operator command for docket-print-correction.ts. Dry run unless --write.
 *
 *   node dist/docket-print-correction.js --bill-version-ids <id>,<id>
 *   node dist/docket-print-correction.js --new-york-stored --batch-size 50 --batches 1 --write
 *
 * --new-york-stored picks New York text prints that Rosetta already holds and
 * that have not yet been fetched from their own print (receipt extractor is
 * not the New York print extractor), oldest bill first. Each batch prints one
 * JSON line of counts; each print, one JSON line of its outcome. A batch with
 * any failure stops the run.
 */
import "dotenv/config";
import { getPool } from "./db";
import {
  correct_print_source,
  type print_correction_outcome,
} from "./docket-print-correction";

type cli_options = {
  ids: string[];
  new_york_stored: boolean;
  batch_size: number;
  batches: number;
  write: boolean;
};

function parse_options(argv: string[]): cli_options {
  const value = (name: string): string | null => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1] : null;
  };
  const ids = (value("--bill-version-ids") ?? "")
    .split(",")
    .map(id => id.trim())
    .filter(Boolean);
  const options: cli_options = {
    ids,
    new_york_stored: argv.includes("--new-york-stored"),
    batch_size: Number(value("--batch-size") ?? 50),
    batches: Number(value("--batches") ?? 1),
    write: argv.includes("--write"),
  };
  if ((ids.length > 0) === options.new_york_stored) {
    throw new Error("give exactly one of --bill-version-ids or --new-york-stored");
  }
  if (!Number.isInteger(options.batch_size) || options.batch_size < 1 || options.batch_size > 200) {
    throw new Error("--batch-size must be 1-200");
  }
  if (!Number.isInteger(options.batches) || options.batches < 1) {
    throw new Error("--batches must be 1 or more");
  }
  for (const id of ids) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error(`not a bill_version_id: ${id}`);
  }
  return options;
}

export const NEW_YORK_STORED_SELECTION_SQL = `
  select version.bill_version_id::text
    from public.civic_genome_bill_version version
    join public.civic_genome_bill bill
      on bill.genome_bill_id = version.genome_bill_id
    join public.docket_bill_source_document document
      on document.source_document_key = version.source_document_key
   where bill.state_code = 'NY'
     and version.document_family = 'text'
     and version.processing_state = 'source_ingested'
     and version.rosetta_source_document_id is not null
     and document.source_url ~ '#[AS]0*[1-9][0-9]*[A-Z]?$'
     and coalesce(version.receipt_json ->> 'text_extractor_version', '')
         not like 'ny-official-print-pdf-v1%'
     and not (version.bill_version_id::text = any($2::text[]))
   order by version.source_bill_id, version.provider_sequence, version.bill_version_id
   limit $1`;

async function main(): Promise<void> {
  const options = parse_options(process.argv.slice(2));
  const attempted: string[] = [];
  let run_failed = false;
  for (let batch = 1; batch <= options.batches; batch += 1) {
    const ids = options.new_york_stored
      ? (await getPool().query<{ bill_version_id: string }>(
          NEW_YORK_STORED_SELECTION_SQL,
          [options.batch_size, attempted],
        )).rows.map(row => row.bill_version_id)
      : options.ids.slice((batch - 1) * options.batch_size, batch * options.batch_size);
    if (ids.length === 0) break;

    const counts: Partial<Record<print_correction_outcome, number>> = {};
    for (const id of ids) {
      attempted.push(id);
      const result = await correct_print_source(id, { write: options.write });
      counts[result.outcome] = (counts[result.outcome] ?? 0) + 1;
      console.log(JSON.stringify({ kind: "print", ...result }));
    }
    console.log(JSON.stringify({
      kind: "batch",
      batch,
      write: options.write,
      prints: ids.length,
      counts,
    }));
    if ((counts.failed ?? 0) > 0) {
      run_failed = true;
      break;
    }
  }
  await getPool().end();
  if (run_failed) process.exitCode = 1;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
