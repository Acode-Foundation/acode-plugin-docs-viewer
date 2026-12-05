// @vitest-environment jsdom
import ExcelJS from "exceljs";
import PptxGenJS from "pptxgenjs";
import {
	importWorkbook,
	exportWorkbook,
} from "../src/engines/runtime/sheetAdapter";
import { sheetReadOnlyReason } from "../src/engines/sheetPolicy";
import { openArchive } from "../src/office/archive";
import {
	readPresentation,
	savePresentation,
	newSlideId,
	presentationDeck,
} from "../src/office/presentationModel";
import { readSlideCharts, chartOptions } from "../src/office/charts";
import { slideParts, xmlPart, first, descendants } from "../src/office/ooxml";
import { render, cleanup } from "@testing-library/react";
import { createElement } from "react";
import { SlideScene } from "../src/office/SlideScene";

it("retains XLSX formulas, styles, merges, dimensions and comments after formatting and structural edits", async () => {
	const book = new ExcelJS.Workbook(),
		sheet = book.addWorksheet("Budget");
	sheet.getCell("A1").value = 12;
	sheet.getCell("A1").font = {
		name: "Arial",
		size: 14,
		bold: true,
		color: { argb: "FF112233" },
	};
	sheet.getCell("A1").fill = {
		type: "pattern",
		pattern: "solid",
		fgColor: { argb: "FFFFFF00" },
	};
	sheet.getCell("A1").numFmt = "$0.00";
	sheet.getCell("A1").note = {
		texts: [{ font: { bold: true }, text: "Keep this comment" }],
	};
	sheet.getCell("B1").value = { formula: "A1*2", result: 24 };
	sheet.getCell("C3").value = "Merged";
	sheet.mergeCells("C3:D3");
	sheet.getColumn(1).width = 25;
	sheet.getRow(1).height = 32;
	const bytes = new Uint8Array(await book.xlsx.writeBuffer()).buffer;
	expect(await sheetReadOnlyReason(bytes)).toBeUndefined();
	const imported = await importWorkbook(bytes, "budget.xlsx");
	const data = imported.data,
		s = data.sheets[data.sheetOrder[0]],
		cell = s.cellData![0][0]!;
	cell.s = { ...(cell.s as object), it: 1 };
	s.cellData![1] = { 0: { v: "Added", t: 1 } };
	s.name = "Updated budget";
	const result = await exportWorkbook(data, "budget.xlsx", bytes),
		reopened = new ExcelJS.Workbook();
	await reopened.xlsx.load(result);
	const saved = reopened.getWorksheet("Updated budget")!;
	expect(saved.getCell("A1").font).toMatchObject({
		bold: true,
		italic: true,
		size: 14,
		name: "Arial",
		color: { argb: "FF112233" },
	});
	expect(saved.getCell("A1").numFmt).toBe("$0.00");
	expect(saved.getCell("A1").note).toMatchObject(
		sheet.getCell("A1").note as object,
	);
	expect(saved.getCell("B1").formula).toBe("A1*2");
	expect(saved.getCell("A2").value).toBe("Added");
	expect(saved.model.merges).toEqual(["C3:D3"]);
	expect(saved.getColumn(1).width).toBe(25);
	expect(saved.getRow(1).height).toBe(32);
	await expect(exportWorkbook(data, "budget.ods", bytes)).rejects.toThrow(
		/xlsx/,
	);
});
it("refuses XLSX structures that the replacement cannot preserve", async () => {
	const book = new ExcelJS.Workbook();
	book.addWorksheet("Locked").getCell("A1").value = 1;
	const zip = await openArchive(
		new Uint8Array(await book.xlsx.writeBuffer()).buffer,
	);
	zip.file("xl/charts/chart1.xml", "<chart/>");
	expect(
		await sheetReadOnlyReason(await zip.generateAsync({ type: "arraybuffer" })),
	).toMatch(/read-only/);
});
async function slides() {
	const ppt = new PptxGenJS();
	ppt.defineLayout({ name: "Original", width: 13.333333, height: 7.5 });
	ppt.layout = "Original";
	let slide = ppt.addSlide();
	slide.addText(
		[
			{ text: "Keep ", options: { bold: true } },
			{ text: "formatting", options: { italic: true } },
		],
		{ x: 1, y: 1, w: 5, h: 1, fontSize: 24 },
	);
	slide.addShape(ppt.ShapeType.rect, {
		x: 1,
		y: 3,
		w: 2,
		h: 1,
		fill: { color: "00AA00" },
	});
	slide.addNotes("Speaker only");
	slide = ppt.addSlide();
	slide.addChart(
		ppt.ChartType.bar,
		[
			{ name: "Actual", labels: ["Loss", "Gain"], values: [-3, 7] },
			{ name: "Forecast", labels: ["Loss", "Gain"], values: [2, 4] },
		],
		{
			x: 1,
			y: 1,
			w: 8,
			h: 4,
			catAxisLabelFontSize: 12,
			showLegend: true,
			showValue: true,
			valAxisLabelFormatCode: "$0.0",
			catAxisLabelPos: "low",
			barGrouping: "stacked",
			chartColors: ["CC0000", "888888"],
		},
	);
	return (await ppt.write({ outputType: "arraybuffer" })) as ArrayBuffer;
}
it("preserves PPTX dimensions, chart data, themes and originals while editing geometry and duplicating notes", async () => {
	const bytes = await slides(),
		source = await readPresentation(bytes);
	expect(await savePresentation(source, source.model)).toEqual(bytes);
	expect(source.model.slides[0].notes).toContain("Speaker only");
	const firstSlide = source.model.slides[0];
	expect(firstSlide.objects.every((o) => o.kind !== "locked")).toBe(true);
	const edited = {
		...firstSlide,
		objects: firstSlide.objects.map((o, i) =>
			i === 1 ? { ...o, left: o.left + 24, width: o.width + 36 } : o,
		),
	};
	const duplicate = { ...edited, id: newSlideId() };
	const model = {
		...source.model,
		slides: [edited, duplicate, source.model.slides[1]],
	};
	const output = await savePresentation(source, model),
		before = await openArchive(bytes),
		after = await openArchive(output);
	expect((await slideParts(after)).length).toBe(3);
	const beforeSize = first(
			(await xmlPart(before, "ppt/presentation.xml"))!,
			"sldSz",
		),
		afterSize = first((await xmlPart(after, "ppt/presentation.xml"))!, "sldSz");
	expect(afterSize?.getAttribute("cx")).toBe(beforeSize?.getAttribute("cx"));
	expect(afterSize?.getAttribute("cy")).toBe(beforeSize?.getAttribute("cy"));
	for (const name of Object.keys(before.files).filter(
		(name) =>
			/ppt\/(charts|theme|slideMasters|embeddings)\//.test(name) &&
			!before.files[name].dir,
	))
		expect(await after.file(name)?.async("uint8array"), name).toEqual(
			await before.file(name)!.async("uint8array"),
		);
	const reopened = await readPresentation(output);
	expect(reopened.model.slides[1].notes).toContain("Speaker only");
	expect(reopened.model.slides[1].objects[1].width).toBeCloseTo(
		edited.objects[1].width,
	);
	const charts = await readSlideCharts(after);
	expect(charts[2][0].series[0].values).toEqual([-3, 7]);
	expect(charts[2][0].series[0].stack).toBe("barChart");
	expect((chartOptions(charts[2][0]).series as any[])[0].data[0].value).toBe(
		-3,
	);
	// Exercise the imported scene and actual ECharts SVG, not only the separate XML parser.
	const measurements = vi
		.spyOn(HTMLCanvasElement.prototype, "getContext")
		.mockReturnValue({
			measureText: (text: string) => ({ width: text.length * 7 }),
		} as unknown as CanvasRenderingContext2D);
	try {
		const deck = presentationDeck(reopened.model);
		const canvas = render(
			createElement(SlideScene, { slide: deck.slides[2], ...deck.size }),
		);
		await vi.waitFor(() =>
			expect(canvas.container.querySelector('[role="img"] svg')).not.toBeNull(),
		);
		expect(
			canvas.container.querySelector('[role="img"]')?.textContent,
		).toContain("Loss");
		expect(
			canvas.container.querySelector('path[fill="#CC0000"]'),
		).not.toBeNull();
	} finally {
		cleanup();
		measurements.mockRestore();
	}
});

it("renders line, area, pie, doughnut and scatter chart caches from real PPTX parts", async () => {
	const ppt = new PptxGenJS();
	ppt.layout = "LAYOUT_WIDE";
	for (const type of ["line", "area", "pie", "doughnut", "scatter"] as const) {
		ppt.addSlide().addChart(
			type,
			type === "scatter"
				? [
						{ name: "X", values: [2, 5] },
						{ name: "Series", values: [3, 7] },
					]
				: [{ name: "Series", labels: ["2", "5"], values: [3, 7] }],
			{ x: 1, y: 1, w: 8, h: 4, showLegend: true, showValue: true },
		);
	}
	const source = await readPresentation(
		(await ppt.write({ outputType: "arraybuffer" })) as ArrayBuffer,
	);
	const deck = presentationDeck(source.model);
	const measurements = vi
		.spyOn(HTMLCanvasElement.prototype, "getContext")
		.mockReturnValue({
			measureText: (text: string) => ({ width: text.length * 7 }),
		} as unknown as CanvasRenderingContext2D);
	try {
		for (const slide of deck.slides) {
			const scene = render(createElement(SlideScene, { slide, ...deck.size }));
			await vi.waitFor(() =>
				expect(
					scene.container.querySelector('[role="img"] svg'),
				).not.toBeNull(),
			);
			expect(
				scene.container.querySelectorAll('[role="img"] svg path').length,
			).toBeGreaterThan(1);
			scene.unmount();
		}
	} finally {
		cleanup();
		measurements.mockRestore();
	}
});
