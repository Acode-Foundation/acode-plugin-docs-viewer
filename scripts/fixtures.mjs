import fs from "node:fs/promises";
import {
	Document,
	Packer,
	Paragraph,
	TextRun,
	Table,
	TableRow,
	TableCell,
} from "docx";
import pptxgen from "pptxgenjs";
import * as XLSX from "xlsx";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
const dir = process.argv[2] || "/private/tmp/acode-docs-fixtures";
await fs.mkdir(dir, { recursive: true });
const doc = new Document({
	sections: [
		{
			children: [
				new Paragraph({
					children: [
						new TextRun({ text: "Project notes", bold: true, size: 38 }),
					],
				}),
				new Paragraph("A local document with editable text."),
				new Paragraph({
					children: [
						new TextRun("Keep this "),
						new TextRun({ text: "formatting", italics: true }),
					],
				}),
				new Table({
					rows: [
						new TableRow({
							children: [
								new TableCell({ children: [new Paragraph("Name")] }),
								new TableCell({ children: [new Paragraph("Status")] }),
							],
						}),
						new TableRow({
							children: [
								new TableCell({ children: [new Paragraph("Docs Workspace")] }),
								new TableCell({
									children: [new Paragraph("Ready for review")],
								}),
							],
						}),
					],
				}),
			],
		},
	],
});
await fs.writeFile(dir + "/sample.docx", await Packer.toBuffer(doc));
const deck = new pptxgen();
deck.layout = "LAYOUT_WIDE";
const slide = deck.addSlide();
slide.background = { color: "20283C" };
slide.addText("Acode Docs Workspace", {
	x: 0.7,
	y: 0.65,
	w: 11,
	h: 1,
	color: "FFFFFF",
	fontSize: 34,
	bold: true,
});
slide.addText("Local files. Familiar tools.", {
	x: 0.7,
	y: 2,
	w: 10,
	h: 1,
	color: "A8C6FF",
	fontSize: 26,
});
slide.addShape(deck.ShapeType.rect, {
	x: 0.7,
	y: 3.8,
	w: 5,
	h: 1.5,
	fill: { color: "3A4C70" },
	line: { color: "3A4C70" },
	radius: 0.15,
});
slide.addText("Review and annotate", {
	x: 1,
	y: 4.1,
	w: 4.5,
	h: 0.6,
	color: "FFFFFF",
	fontSize: 20,
});
slide.addNotes("Remember to review the offline export.");
const second = deck.addSlide();
second.addText("Second slide", { x: 1, y: 1, w: 10, h: 1, fontSize: 30 });
await deck.writeFile({ fileName: dir + "/sample.pptx" });
const book = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(
	book,
	XLSX.utils.aoa_to_sheet([
		["Item", "Quantity", "Price"],
		["Notebook", 3, 120],
		["Pencil", 10, 5],
	]),
	"Inventory",
);
book.Sheets.Inventory.D2 = { t: "n", f: "B2*C2", v: 360 };
book.Sheets.Inventory["!ref"] = "A1:D3";
XLSX.utils.book_append_sheet(
	book,
	XLSX.utils.aoa_to_sheet([["Notes"], ["Local offline workbook"]]),
	"Notes",
);
await fs.writeFile(
	dir + "/sample.xlsx",
	XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
);
const pdf = await PDFDocument.create();
const font = await pdf.embedFont(StandardFonts.Helvetica);
for (let i = 1; i <= 2; i++) {
	const page = pdf.addPage([595, 842]);
	page.drawText("Acode Docs Workspace", {
		x: 45,
		y: 760,
		size: 24,
		font,
		color: rgb(0.1, 0.16, 0.3),
	});
	page.drawText("Select this text to test highlights and search.", {
		x: 45,
		y: 710,
		size: 14,
		font,
	});
	page.drawText("Page " + i, { x: 45, y: 660, size: 12, font });
}
await fs.writeFile(dir + "/sample.pdf", await pdf.save());
console.log("Created synthetic fixtures in " + dir);
