import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { forEachXlsxRow, type XlsxSourceRow } from "./services/fresh-corpus-reconciliation-v1";
import { parseXlsxAtomic } from "./services/fresh-corpus-atomic-v1";
import { create_worksheet_validator } from "./services/xlsx-workbook-structure";

async function fixtureWorkbook(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8"?>
    <workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <sheets><sheet name="WA Resource Directory" sheetId="1" r:id="rId1"/></sheets>
    </workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
    </Relationships>`);
  zip.file("xl/worksheets/sheet1.xml", `<?xml version="1.0" encoding="UTF-8"?>
    <worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Luminari authored directory</t></is></c></row>
      <row r="2">
        <c r="A2" t="inlineStr"><is><t>Name</t></is></c>
        <c r="B2" t="inlineStr"><is><t>Address</t></is></c>
        <c r="C2" t="inlineStr"><is><t>Computed</t></is></c>
      </row>
      <row r="3">
        <c r="A3" t="inlineStr"><is><t>Example Resource</t></is></c>
        <c r="B3" t="inlineStr"><is><t>123 Main Street</t></is></c>
        <c r="C3"><f>1+1</f><v>2</v></c>
      </row>
    </sheetData></worksheet>`);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

describe("fresh corpus workbook parser", () => {
  it("reads Target-before-Id relationships and reordered sheet attributes in both parsers", async () => {
    const zip = await JSZip.loadAsync(await fixtureWorkbook());
    zip.file("xl/workbook.xml", `<workbook><sheets><sheet r:id='rId1' sheetId='1' name='WA Resource &amp; Directory'/></sheets></workbook>`);
    zip.file("xl/_rels/workbook.xml.rels", `<Relationships><Relationship Type='http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet' Target='/xl/worksheets/sheet1.xml' Id='rId1'/></Relationships>`);
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const rows: XlsxSourceRow[] = [];
    expect(await forEachXlsxRow(buffer, row => { rows.push(row); })).toBe(3);
    expect(rows[2].sheet).toBe("WA Resource & Directory");
    expect(rows[2].values.Address).toBe("123 Main Street");
    const atomic = await parseXlsxAtomic(buffer, "fixture", null);
    expect(atomic).toHaveLength(1);
    expect(atomic[0].source_relation).toBe("WA Resource & Directory");
    expect(atomic[0].parser_version).toBe("fresh_atomic_parser_v1.0.4");
  });

  it.each(["relationship", "worksheet", "metadata"])("fails instead of reporting success when %s is missing", async missing => {
    const zip = await JSZip.loadAsync(await fixtureWorkbook());
    if (missing === "relationship") zip.file("xl/_rels/workbook.xml.rels", "<Relationships/>");
    if (missing === "worksheet") zip.remove("xl/worksheets/sheet1.xml");
    if (missing === "metadata") zip.remove("xl/workbook.xml");
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    await expect(forEachXlsxRow(buffer, () => {})).rejects.toThrow(/xlsx_/);
    await expect(parseXlsxAtomic(buffer, "fixture", null)).rejects.toThrow(/xlsx_/);
  });

  it("retains preamble, header, data, address, and formula metadata", async () => {
    const rows: XlsxSourceRow[] = [];
    await forEachXlsxRow(await fixtureWorkbook(), row => { rows.push(row); });

    expect(rows).toHaveLength(3);
    expect(rows.map(row => row.row_role)).toEqual(["preamble", "header", "data"]);
    expect(rows[2].header_row).toBe(2);
    expect(rows[2].values).toMatchObject({ Name: "Example Resource", Address: "123 Main Street", Computed: "2" });
    expect(rows[2].cells.find(cell => cell.reference === "C3")).toMatchObject({ value: "2", formula: "1+1" });
  });

  it.each([
    ["truncated worksheet", '<worksheet><sheetData><row r="1">'],
    ["unclosed row", '<worksheet><sheetData><row r="1"></sheetData></worksheet>'],
    ["missing shared string", '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>'],
    ["absent sheet data", '<worksheet></worksheet>'],
  ])("rejects %s in both runtime readers instead of returning successful zero rows", async (_label, worksheet) => {
    const zip = await JSZip.loadAsync(await fixtureWorkbook());
    zip.file("xl/worksheets/sheet1.xml", worksheet);
    const source = await zip.generateAsync({ type: "nodebuffer" });
    await expect(forEachXlsxRow(source, () => {})).rejects.toThrow(/xlsx_/);
    await expect(parseXlsxAtomic(source, "fixture", null)).rejects.toThrow(/xlsx_/);
  });

  it("retains Unicode when a UTF-8 character spans worksheet stream chunks", async () => {
    const zip = await JSZip.loadAsync(await fixtureWorkbook());
    const prefix = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Address</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>';
    const value = "x".repeat(16383 - Buffer.byteLength(prefix)) + "é";
    zip.file("xl/worksheets/sheet1.xml", prefix + value + '</t></is></c></row></sheetData></worksheet>');
    const rows: XlsxSourceRow[] = [];
    await forEachXlsxRow(await zip.generateAsync({ type: "nodebuffer" }), row => { rows.push(row); });
    expect(rows[1].values.Name).toBe(value);
    expect(rows[1].cells[0].value).toBe(value);
  });

  // Row 1620 of pass3_program_card in luminari_resource_directory (9).xlsx.
  // Its address and website are empty, and the workbook writes an empty cell
  // as one self-closing tag. The phone was read as a website number before.
  it("keeps an empty self-closing cell from taking the value of the next cell", async () => {
    const text = ["program_name", "address", "phone", "website", "eligibility",
      "MMIW resources – WA State", "1-800-562-6025", "Families of MMIW cases"];
    const zip = await JSZip.loadAsync(await fixtureWorkbook());
    zip.file("xl/sharedStrings.xml", `<sst><si/>${text.map(value => `<si><t>${value}</t></si>`).join("")}</sst>`);
    zip.file("xl/worksheets/sheet1.xml", `<worksheet><sheetData>
      <row r="1">${["E", "F", "G", "H", "I"].map((column, index) => `<c r="${column}1" s="3" t="s"><v>${index + 1}</v></c>`).join("")}</row>
      <row r="2"/>
      <row r="1620"><c r="E1620" s="3" t="s"><v>6</v></c><c r="F1620" s="3"/><c r="G1620" s="3" t="s"><v>7</v></c><c r="H1620" s="3"/><c r="I1620" s="3" t="s"><v>8</v></c></row>
    </sheetData></worksheet>`);
    const source = await zip.generateAsync({ type: "nodebuffer" });
    const expected = { program_name: text[5], phone: text[6], eligibility: text[7] };
    const rows: XlsxSourceRow[] = [];
    await forEachXlsxRow(source, row => { rows.push(row); });
    expect(rows[1].row).toBe(1620);
    expect(rows[1].values).toEqual(expected);
    expect(rows[1].cells.map(cell => [cell.reference, cell.value])).toEqual([
      ["E1620", text[5]], ["F1620", ""], ["G1620", text[6]], ["H1620", ""], ["I1620", text[7]],
    ]);
    const atomic = await parseXlsxAtomic(source, "fixture", null);
    expect(atomic).toHaveLength(1);
    expect(JSON.stringify(atomic[0])).toContain("1620");
    for (const value of Object.values(expected)) expect(JSON.stringify(atomic[0])).toContain(value);
    expect(JSON.stringify(atomic[0])).not.toContain('"address"');
  });

  it("does not interpret comments, CDATA text or processing instructions as worksheet structure", () => {
    const xml = '<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t><![CDATA[literal <row> text]]></t></is></c></row><!-- <row>comment</row> --></sheetData><?source note="<row>"?></worksheet>';
    for (const chunk_size of [1, 7, xml.length]) {
      const validator = create_worksheet_validator("Source");
      for (let offset = 0; offset < xml.length; offset += chunk_size) validator.consume_chunk(xml.slice(offset, offset + chunk_size));
      expect(() => validator.finish()).not.toThrow();
    }
  });
});
