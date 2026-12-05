import { readFileSync } from "node:fs";
import { PDFDocument, PDFPage } from "pdf-lib";
import type { PdfAnnotation, PdfPageState } from "types/pdf";
import { buildEditedPdf, validatePdfBytes } from "../pdfExportCore";

const signature =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XwVJAAAAAElFTkSuQmCC";

test("exports readable pages with rotation and every annotation type", async () => {
	const drawLine = vi.spyOn(PDFPage.prototype, "drawLine");
	const source = await PDFDocument.create();
	source.setTitle("Local contract");
	source.addPage([300, 400]);
	const sourceBytes = await source.save();
	const pages: PdfPageState[] = [
		{
			id: "page-1",
			sourceId: "source-primary",
			sourceIndex: 0,
			rotation: 90,
			width: 300,
			height: 400,
		},
	];
	const annotations: PdfAnnotation[] = [
		{
			id: "highlight",
			kind: "highlight",
			pageId: "page-1",
			color: "#f97316",
			opacity: 0.35,
			rects: [{ x: 0.1, y: 0.1, width: 0.4, height: 0.05 }],
		},
		{
			id: "ink",
			kind: "ink",
			pageId: "page-1",
			color: "#0ea5e9",
			strokeScale: 1.5,
			width: 4,
			strokes: [
				[
					{ x: 0.1, y: 0.3 },
					{ x: 0.5, y: 0.35 },
				],
				[
					{ x: 0.2, y: 0.38 },
					{ x: 0.6, y: 0.42 },
				],
			],
		},
		{
			id: "text",
			kind: "text",
			pageId: "page-1",
			color: "#7c3aed",
			fontSize: 18,
			text: "Café résumé",
			x: 0.1,
			y: 0.45,
			width: 0.6,
			height: 0.12,
		},
		{
			id: "signature",
			kind: "signature",
			pageId: "page-1",
			color: "#1f2937",
			imageDataUrl: signature,
			x: 0.2,
			y: 0.7,
			width: 0.4,
			height: 0.1,
		},
		{
			id: "image",
			kind: "image",
			pageId: "page-1",
			imageDataUrl: signature,
			x: 0.55,
			y: 0.7,
			width: 0.2,
			height: 0.1,
		},
	];
	const output = await buildEditedPdf(
		{ preparedBytes: copyBuffer(sourceBytes) },
		pages,
		annotations,
		readFont(),
		() => undefined,
	);
	const reopened = await PDFDocument.load(output);
	expect(reopened.getPageCount()).toBe(1);
	expect(reopened.getPage(0).getRotation().angle).toBe(90);
	expect(reopened.getTitle()).toBe("Local contract");
	expect(output.byteLength).toBeGreaterThan(sourceBytes.byteLength);
	expect(drawLine).toHaveBeenCalledWith(
		expect.objectContaining({ thickness: 6 }),
	);
	drawLine.mockRestore();
	await expect(validatePdfBytes(copyBuffer(output))).resolves.toBeUndefined();
});

test("composes pages from multiple sources while preserving primary metadata", async () => {
	const primary = await PDFDocument.create();
	primary.setTitle("Primary document");
	primary.addPage([200, 300]);
	const joined = await PDFDocument.create();
	joined.addPage([420, 520]);
	joined.addPage([430, 530]);
	const pages: PdfPageState[] = [
		{
			id: "joined-page",
			sourceId: "joined",
			sourceIndex: 1,
			rotation: 0,
			width: 430,
			height: 530,
		},
		{
			id: "primary-page",
			sourceId: "primary",
			sourceIndex: 0,
			rotation: 0,
			width: 200,
			height: 300,
		},
	];
	const output = await buildEditedPdf(
		{
			sources: [
				{
					bytes: copyBuffer(await primary.save()),
					id: "primary",
					primary: true,
				},
				{
					bytes: copyBuffer(await joined.save()),
					id: "joined",
					primary: false,
				},
			],
		},
		pages,
		[],
		readFont(),
		() => undefined,
	);
	const reopened = await PDFDocument.load(output);
	expect(reopened.getPageCount()).toBe(2);
	expect(reopened.getPage(0).getSize()).toEqual({ width: 430, height: 530 });
	expect(reopened.getPage(1).getSize()).toEqual({ width: 200, height: 300 });
	expect(reopened.getTitle()).toBe("Primary document");
});

test("rejects missing annotation glyphs instead of exporting invisible text", async () => {
	const source = await PDFDocument.create();
	source.addPage([300, 400]);
	await expect(
		buildEditedPdf(
			{ preparedBytes: copyBuffer(await source.save()) },
			[
				{
					id: "page",
					sourceId: "source",
					sourceIndex: 0,
					rotation: 0,
					width: 300,
					height: 400,
				},
			],
			[
				{
					id: "text",
					kind: "text",
					pageId: "page",
					color: "#000000",
					text: "中文",
					fontSize: 12,
					x: 0,
					y: 0,
					width: 0.5,
					height: 0.2,
				},
			],
			readFont(),
			() => {},
		),
	).rejects.toThrow("does not support");
});

function readFont() {
	const data = readFileSync(
		"node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff",
	);
	return new Uint8Array(data);
}

function copyBuffer(data: Uint8Array) {
	return data.buffer.slice(
		data.byteOffset,
		data.byteOffset + data.byteLength,
	) as ArrayBuffer;
}
