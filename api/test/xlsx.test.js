// The small .xlsx writer / reader used by the players template and import
const test = require("node:test");
const assert = require("node:assert/strict");
const { buildXlsx, readXlsx, zip } = require("../xlsx");

test("xlsx: what buildXlsx writes reads back", () => {
  const rows = [["game_id", "name", "lane", "role"], ["123", "ສົມ & <มิด>", "EXP", "Starter"], ["", "", "", "Sub"]];
  const back = readXlsx(buildXlsx(rows, { textCols: [0], listRows: 10, lists: [{ col: 2, values: ["EXP", "Gold"] }] }));
  assert.deepEqual(back.slice(0, 3), [rows[0], rows[1], ["", "", "", "Sub"]]);
});

test("xlsx: reads a sheet saved the way Excel saves it (shared strings, numbers, gaps, other sheet path)", () => {
  const wb = `<workbook xmlns:r="r"><sheets><sheet name="Team" sheetId="3" r:id="rId7"/></sheets></workbook>`;
  const rels = `<Relationships><Relationship Id="rId7" Type="x" Target="worksheets/sheet3.xml"/></Relationships>`;
  const shared = `<sst><si><t>game_id</t></si><si><t>name</t></si><si><r><t>Ja</t></r><r><t xml:space="preserve">ck &amp; Co</t></r></si><si><t>Sub</t></si></sst>`;
  const sheet = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="str"><v>role</v></c></row>` +
    `<row r="3"><c r="A3"><v>1234567890</v></c><c r="B3" t="s"><v>2</v></c><c r="D3" t="s"><v>3</v></c></row></sheetData></worksheet>`;
  const buf = zip([{ name: "xl/workbook.xml", data: wb }, { name: "xl/_rels/workbook.xml.rels", data: rels },
    { name: "xl/sharedStrings.xml", data: shared }, { name: "xl/worksheets/sheet3.xml", data: sheet }]);
  assert.deepEqual(readXlsx(buf), [["game_id", "name", "", "role"], [], ["1234567890", "Jack & Co", "", "Sub"]]);
});
