const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const documentRelationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRelationships = "http://schemas.openxmlformats.org/package/2006/relationships";
const encoder = new TextEncoder();

const packageFiles = {
  "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
    <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
    <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  </Types>`,
  "_rels/.rels": `<Relationships xmlns="${packageRelationships}">
    <Relationship Id="rId1" Type="${documentRelationships}/officeDocument" Target="xl/workbook.xml"/>
  </Relationships>`,
  "xl/workbook.xml": `<workbook xmlns="${spreadsheet}" xmlns:r="${documentRelationships}">
    <sheets><sheet name="审核结果" sheetId="1" r:id="rId1"/></sheets>
  </workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageRelationships}">
    <Relationship Id="rId1" Type="${documentRelationships}/worksheet" Target="worksheets/sheet1.xml"/>
    <Relationship Id="rId2" Type="${documentRelationships}/styles" Target="styles.xml"/>
  </Relationships>`,
  "xl/styles.xml": `<styleSheet xmlns="${spreadsheet}">
    <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
    <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
    <borders count="1"><border/></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="2">
      <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
      <xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1">
        <alignment vertical="top" wrapText="1"/>
      </xf>
    </cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`,
};

const valueText = values => values.map(value => value.text).join("\n");

function tableCells(row, columns, index) {
  if (!row) return Array(columns.length + 1).fill("");
  return [String(index + 1), ...columns.map(column => {
    const cell = (column.field_key && row.find(item => item.raw.field_key === column.field_key)) ||
      row.find(item => item.raw.field_name === column.field_name);
    return cell ? valueText(cell.values) : "";
  })];
}

function reviewRows(fields) {
  const rows = [];
  const plain = fields.filter(field => field.type !== "table");
  if (plain.length) {
    rows.push(["字段名称", "抽取结果", "协同结果"]);
    for (const field of plain) rows.push([field.name, valueText(field.originalValues), valueText(field.values)]);
  }
  for (const field of fields.filter(item => item.type === "table")) {
    const columns = field.columns;
    const heading = ["行号", ...columns.map(column => column.field_name || column.field_key)];
    rows.push([], [field.name]);
    if (!columns.length) continue;
    rows.push(["抽取结果", ...Array(columns.length + 1).fill(""), "协同结果"]);
    rows.push([...heading, "", ...heading]);
    const length = Math.max(field.originalRows.length, field.rows.length);
    for (let index = 0; index < length; index += 1) {
      const original = tableCells(field.originalRows[index], columns, index);
      const current = tableCells(field.rows[index], columns, index);
      rows.push([...original, "", ...current]);
    }
  }
  return rows;
}

function columnName(index) {
  let result = "";
  for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
    result = String.fromCharCode(65 + (number - 1) % 26) + result;
  }
  return result;
}

function xmlText(value) {
  return String(value ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function worksheet(rows) {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 1);
  if (rows.length > 1_048_576 || width > 16_384) throw new RangeError("审核结果超出 Excel 工作表大小限制。");
  const data = rows.map((row, index) => {
    const rowNumber = index + 1;
    const cells = row.map((value, column) => {
      if (!value) return "";
      const address = columnName(column) + rowNumber;
      return `<c r="${address}" s="1" t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
    }).join("");
    const lineCount = row.reduce((max, value) => Math.max(max, String(value).split("\n").length), 1);
    const height = lineCount > 1 ? ` ht="${Math.min(180, lineCount * 15)}" customHeight="1"` : "";
    return `<row r="${rowNumber}"${height}>${cells}</row>`;
  }).join("");
  return `<worksheet xmlns="${spreadsheet}"><cols><col min="1" max="${width}" width="22" customWidth="1"/></cols>`
    + `<sheetData>${data}</sheetData></worksheet>`;
}

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  }
  return (value ^ 0xffffffff) >>> 0;
}

// Store the small text parts without compression using the ZIP record layout.
function zip(files) {
  const records = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const [path, value] of Object.entries(files)) {
    const name = encoder.encode(path);
    const content = encoder.encode(declaration + value);
    const checksum = crc32(content);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(12, 33, true); // January 1, 1980 in ZIP date format.
    local.setUint32(14, checksum, true);
    local.setUint32(18, content.length, true);
    local.setUint32(22, content.length, true);
    local.setUint16(26, name.length, true);
    records.push(local.buffer, name, content);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(14, 33, true);
    central.setUint32(16, checksum, true);
    central.setUint32(20, content.length, true);
    central.setUint32(24, content.length, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    directory.push(central.buffer, name);
    directorySize += central.byteLength + name.length;
    offset += local.byteLength + name.length + content.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, directory.length / 2, true);
  end.setUint16(10, directory.length / 2, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...records, ...directory, end.buffer], { type: mime });
}

export function createReviewWorkbook(fields) {
  return zip({ ...packageFiles, "xl/worksheets/sheet1.xml": worksheet(reviewRows(fields)) });
}
