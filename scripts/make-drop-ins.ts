/** Writes a new, fictional submission to drop into the product: a saved email, a PDF, an Excel schedule and a claims list, plus the broker's reply. Run: npm run drop-ins */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import PDFDocument from "pdfkit";

const dir = path.resolve("samples/to-add/alder-creek-brewing");
fs.mkdirSync(path.join(dir, "reply"), { recursive: true });
const put = (f: string, t: string | Buffer) => fs.writeFileSync(path.join(dir, f), t);

function pdf(file: string, title: string, lines: string[]) {
  return new Promise<void>((done) => {
    const p = new PDFDocument({ size: "LETTER", margin: 60, info: { Title: title, CreationDate: new Date("2026-12-29T00:00:00Z") } }), s = fs.createWriteStream(path.join(dir, file));
    p.pipe(s); p.font("Helvetica-Bold").fontSize(15).text(title).moveDown(0.8); p.font("Helvetica").fontSize(10);
    for (const l of lines) l ? p.text(l, { lineGap: 4 }) : p.moveDown(0.8);
    p.end(); s.on("finish", () => done());
  });
}
/** The smallest valid Excel file: one sheet, stored without compression. */
function xlsx(rows: (string | number)[][]): Buffer {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"), col = (i: number) => String.fromCharCode(65 + i), head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", pkg = "http://schemas.openxmlformats.org/package/2006";
  const sheet = rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => c === "" ? "" : typeof c === "number" ? `<c r="${col(x)}${y + 1}"><v>${c}</v></c>` : `<c r="${col(x)}${y + 1}" t="inlineStr"><is><t>${esc(c)}</t></is></c>`).join("")}</row>`).join("");
  const files: [string, string][] = [
    ["[Content_Types].xml", `${head}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
    ["_rels/.rels", `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Values" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ["xl/worksheets/sheet1.xml", `${head}<worksheet xmlns="${main}"><sheetData>${sheet}</sheetData></worksheet>`],
  ];
  const local: Buffer[] = [], central: Buffer[] = []; let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(30), c = Buffer.alloc(46), crc = zlib.crc32(d);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x5d9d, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x5d9d, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    local.push(h, n, d); central.push(c, n); at += 30 + n.length + d.length;
  }
  const dirs = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dirs.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, dirs, end]);
}

put("1_broker_email.eml", `From: Nadia Osei <nadia.osei@carrowpartners.example>
To: submissions@tarnfield.example
Subject: New submission: Alder Creek Brewing
Date: Tue, 29 Dec 2026 15:12:00 -0500
Content-Type: text/plain; charset=utf-8

Hi team,

Please find Alder Creek Brewing attached. They brew in Cincinnati and keep a bottling and storage building in Covington. Property and general liability, to start on February 8.

One other insurer is looking at this, so an early answer would help.

Nadia
`);
await pdf("2_application.pdf", "Commercial property and GL application", [
  "Applicant: Alder Creek Brewing Company LLC", "Business description: Craft brewery with a taproom, bottling line and storage", "Occupancy: Brewing, bottling and beverage storage", "Effective date: 2027-02-08", "Coverage requested: Property and general liability",
  "Any policy cancelled or non-renewed in the last 5 years: No", "",
  "Operations", "The brewhouse uses two gas fired kettles. Grain is stored in an outdoor silo with explosion venting.", "The Covington building holds finished stock on racks up to 16 feet high.",
  "Sprinklers cover the bottling hall at Covington. The rack storage area at the rear does not have them yet.", "The taproom seats 120 and closes at 11 pm. Staff are trained in responsible service."]);
put("3_schedule_of_values.xlsx", xlsx([
  ["Location", "Address", "Occupancy", "Construction", "Year built", "Area sq ft", "Roof year", "Sprinklers", "Building value", "Contents value", "Business income value"],
  [1, "2714 Spring Grove Avenue, Cincinnati, OH 45225", "Brewery and taproom", "Masonry non-combustible", 1999, 22000, 2017, "Full", 3600000, 2900000, 1400000],
  [2, "415 Russell Street, Covington, KY 41011", "Bottling and storage", "Masonry non-combustible", 1988, 38000, "", "Full", 2700000, 1800000, 500000]]));
put("4_loss_run.csv", ["Insured,Alder Creek Brewing Company LLC", "Valued as of,2026-12-11", "Policy period,Earned premium", "2021-2022,38200", "2022-2023,39900", "2023-2024,42300", "2024-2025,45100", "2025-2026,47800", "Date of loss,Line,Description,Total incurred", "2023-05-20,Property,Glycol leak damaged finished stock,18600", "2025-08-03,General liability,Guest slipped in the taproom,9400"].join("\n") + "\n");
await pdf("reply/covington_building_letter.pdf", "Covington building details", ["Applicant: Alder Creek Brewing Company LLC", "", "Location 2", "Address: 415 Russell Street, Covington, KY 41011", "Roof year: 2014", "Sprinklers: Partial, the rack storage area is due to be covered by April 30, 2027"]);
put("reply/reply.txt", "Hi Maya,\n\nThe Covington roof was replaced in 2014. You are right about the sprinklers there. The rack storage area is not covered yet. The contractor starts in March, and I attach a letter from the client.\n\nNadia\n");
console.log("Wrote", dir);
