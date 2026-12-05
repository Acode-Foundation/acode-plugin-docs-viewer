// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import * as mupdf from "mupdf";
import { correctPdf } from "../src/engines/runtime/pdfCore";

async function fixture(objects = false) {
	const doc = await PDFDocument.create();
	const page = doc.addPage([595, 842]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Original selectable text", { x: 45, y: 700, size: 14, font });
	page.drawText("Keep this line", { x: 45, y: 660, size: 14, font });
	if (objects)
		page.drawRectangle({
			x: 400,
			y: 400,
			width: 20,
			height: 20,
			color: rgb(1, 0, 0),
		});
	return new Uint8Array(await doc.save()).buffer;
}
describe("bounded PDF correction gate", () => {
	it("removes original text and preserves other content and an existing annotation", async () => {
		const source = mupdf.Document.openDocument(
			await fixture(),
			"application/pdf",
		) as mupdf.PDFDocument;
		const page = source.loadPage(0);
		const annotation = page.createAnnotation("Text");
		annotation.setRect([400, 400, 420, 420]);
		annotation.setContents("Keep my comment");
		const buffer = source.saveToBuffer({ compress: true });
		const bytes = new Uint8Array(buffer.asUint8Array()).buffer;
		buffer.destroy();
		page.destroy();
		source.destroy();
		const output = correctPdf(bytes, { 0: { 0: "Corrected text" } });
		const doc = mupdf.Document.openDocument(
			output,
			"application/pdf",
		) as mupdf.PDFDocument;
		const result = doc.loadPage(0);
		const text = result.toStructuredText("").asText();
		expect(text).not.toContain("Original selectable text");
		expect(text).toContain("Corrected text");
		expect(text).toContain("Keep this line");
		expect(result.getAnnotations().map((a) => a.getContents())).toContain(
			"Keep my comment",
		);
		result.destroy();
		doc.destroy();
	});
	it("rejects overflow, unsupported glyphs and pages with objects", async () => {
		const bytes = await fixture();
		expect(() =>
			correctPdf(bytes, { 0: { 0: "Too long ".repeat(30) } }),
		).toThrow("fit inside");
		expect(() => correctPdf(bytes, { 0: { 0: "हिन्दी" } })).toThrow(
			"safely corrected",
		);
		const complex = await fixture(true);
		expect(() => correctPdf(complex, { 0: { 0: "Correction" } })).toThrow(
			"safely corrected",
		);
	});
});
