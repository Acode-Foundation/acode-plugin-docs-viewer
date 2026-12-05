// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { parseXml, serializeXml } from "../../src/office/archive";
import { children, descendants, first } from "../../src/office/ooxml";
import JSZip from "jszip";
import createStyleWriter from "../../src/office/sheetEditing/writeStyle";
import * as XLSX from "xlsx";
import resolveCellStyle, {
	applyCellStyle,
} from "../../src/office/sheetEditing/formatting";
import {
	baselineStyle,
	buildWorkbook,
	readWorkbook,
	spreadsheetSaveName,
} from "../../src/office/sheetEditing/workbook";

const cell = { kind: "cell", row: 0, column: 0 } as const;

test("styles survive export and reopen, including overlapping row and column colors, formulas, comments and original styles", async () => {
	const initial = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(
		initial,
		XLSX.utils.aoa_to_sheet([
			["Budget", 3],
			[5, 2],
		]),
		"Sheet1",
	);
	initial.Sheets.Sheet1.B2 = { t: "n", f: "SUM(A2:B1)", v: 8 };
	initial.Sheets.Sheet1.A1.c = [{ a: "Author", t: "Keep this comment" }];
	const zip = await JSZip.loadAsync(
		XLSX.write(initial, { type: "array", bookType: "xlsx" }),
	);
	const styles = parseXml(await zip.file("xl/styles.xml")!.async("string"));
	const originalFont = children(first(styles, "fonts"))[0];
	const fontColor = first(originalFont, "color")!;
	fontColor.removeAttribute("theme");
	fontColor.setAttribute("rgb", "FF123456");
	zip.file("xl/styles.xml", serializeXml(styles));
	const book = await readWorkbook(
		await zip.generateAsync({ type: "arraybuffer" }),
		"Budget.xlsx",
	);
	let formatting = applyCellStyle(undefined, cell, {
		bold: true,
		italic: true,
		underline: true,
		strikethrough: true,
		fontSize: 18,
		fontFamily: "Georgia",
		horizontal: "center",
		wrapText: true,
	});
	formatting = applyCellStyle(
		formatting,
		{ ...cell, kind: "row" },
		{ fill: "#ffcc00", color: "#ff0000" },
	);
	formatting = applyCellStyle(
		formatting,
		{ ...cell, kind: "column" },
		{ fill: "#abcdef" },
	);
	const bytes = await buildWorkbook(
		book,
		{ Sheet1: { A2: { input: "7" } } },
		"Budget.xlsx",
		{},
		{ Sheet1: formatting },
	);
	const reopened = await readWorkbook(bytes, "Budget.xlsx");
	expect(reopened.Sheets.Sheet1.A2.v).toBe(7);
	expect(reopened.Sheets.Sheet1.B2.f).toBe("SUM(A2:B1)");
	expect(reopened.Sheets.Sheet1.A1.c?.[0].t).toBe("Keep this comment");
	expect(baselineStyle(reopened, "Sheet1", "A1", 0, 0)).toMatchObject({
		fill: "#ABCDEF",
		color: "#FF0000",
		bold: true,
		italic: true,
		underline: true,
		strikethrough: true,
		fontFamily: "Georgia",
		fontSize: 18,
		horizontal: "center",
		wrapText: true,
	});
	expect(baselineStyle(reopened, "Sheet1", "B1", 0, 1)).toMatchObject({
		fill: "#FFCC00",
		color: "#FF0000",
	});
	expect(baselineStyle(reopened, "Sheet1", "A900000", 899999, 0)).toMatchObject(
		{
			fill: "#ABCDEF",
			color: "#123456",
		},
	);
	const output = await JSZip.loadAsync(bytes);
	const xml = parseXml(
		await output.file("xl/worksheets/sheet1.xml")!.async("string"),
	);
	expect(descendants(xml, "c").length).toBeLessThan(20);
});

test("reapplying one row property does not revive its older color over a later column color", () => {
	const row = { ...cell, kind: "row" } as const,
		column = { ...cell, kind: "column" } as const;
	let formatting = applyCellStyle(undefined, row, {
		fill: "#ff0000",
		bold: true,
	});
	formatting = applyCellStyle(formatting, column, { fill: "#00ff00" });
	formatting = applyCellStyle(formatting, row, { italic: true });
	const resolve = resolveCellStyle;
	expect(resolve({}, formatting, 0, 0)).toMatchObject({
		fill: "#00ff00",
		bold: true,
		italic: true,
	});
	expect(Object.keys(formatting.rows)).toHaveLength(1);
	expect(Object.keys(formatting.columns)).toHaveLength(1);
	expect(formatting.cells).toEqual({});
});

test("formatted CSV saves an XLSX copy with its cell contents and styles", async () => {
	const book = await readWorkbook(
		new Uint8Array(Array.from(Buffer.from("Value,Count\nApples,3"))).buffer,
		"Budget.csv",
	);
	const formatting = {
		Sheet1: applyCellStyle(undefined, cell, {
			color: "#123456",
			fill: "#fedcba",
		}),
	};
	expect(spreadsheetSaveName("Budget.csv", formatting)).toBe("Budget.xlsx");
	expect(spreadsheetSaveName("Budget.csv", {})).toBe("Budget.csv");
	const result = await readWorkbook(
		await buildWorkbook(book, {}, "Budget.xlsx", {}, formatting),
		"Budget.xlsx",
	);
	expect(String(result.Sheets.Sheet1.A1.v)).toBe("Value");
	expect(baselineStyle(result, "Sheet1", "A1", 0, 0)).toMatchObject({
		color: "#123456",
		fill: "#FEDCBA",
	});
});

test("leaves automatic document text colors to the app theme", async () => {
	const book = await readWorkbook(
		new Uint8Array(readFileSync("tests/fixtures/blank/blank.xlsx")).buffer,
		"blank.xlsx",
	);
	expect(baselineStyle(book, "Sheet1", "A1", 0, 0).color).toBeUndefined();
});

test("a style on a distant blank cell extends the used range without filling intervening cells", async () => {
	const book = await readWorkbook(
		new Uint8Array(readFileSync("tests/fixtures/blank/blank.xlsx")).buffer,
		"blank.xlsx",
	);
	const formatting = {
		Sheet1: applyCellStyle(
			undefined,
			{ kind: "cell", row: 999, column: 25 },
			{ fill: "#aabbcc" },
		),
	};
	const bytes = await buildWorkbook(book, {}, "blank.xlsx", {}, formatting);
	const reopened = await readWorkbook(bytes, "blank.xlsx");
	expect(reopened.Sheets.Sheet1["!ref"]).toBe("A1:Z1000");
	expect(baselineStyle(reopened, "Sheet1", "Z1000", 999, 25).fill).toBe(
		"#AABBCC",
	);
	const zip = await JSZip.loadAsync(bytes),
		xml = parseXml(await zip.file("xl/worksheets/sheet1.xml")!.async("string"));
	expect(descendants(xml, "c").length).toBeLessThan(3);
});

test("preserves imported row and column fonts when coloring intersecting blank cells", async () => {
	const zip = await JSZip.loadAsync(
		readFileSync("tests/fixtures/blank/blank.xlsx"),
	);
	const styles = parseXml(await zip.file("xl/styles.xml")!.async("string"));
	const writer = createStyleWriter(styles);
	const rowStyle = writer(0, { color: "#aa0000", bold: true }),
		columnStyle = writer(0, { color: "#009900", fontFamily: "Georgia" });
	const xml = parseXml(
		await zip.file("xl/worksheets/sheet1.xml")!.async("string"),
	);
	const data = first(xml, "sheetData")!,
		row = xml.createElementNS(data.namespaceURI, "row"),
		cols = xml.createElementNS(data.namespaceURI, "cols"),
		col = xml.createElementNS(data.namespaceURI, "col");
	row.setAttribute("r", "1");
	row.setAttribute("s", String(rowStyle));
	row.setAttribute("customFormat", "1");
	data.append(row);
	col.setAttribute("min", "3");
	col.setAttribute("max", "3");
	col.setAttribute("style", String(columnStyle));
	cols.append(col);
	data.before(cols);
	zip.file("xl/styles.xml", serializeXml(styles));
	zip.file("xl/worksheets/sheet1.xml", serializeXml(xml));
	const book = await readWorkbook(
		await zip.generateAsync({ type: "arraybuffer" }),
		"blank.xlsx",
	);
	let formatting = applyCellStyle(
		undefined,
		{ kind: "row", row: 2, column: 0 },
		{ fill: "#ff0000" },
	);
	formatting = applyCellStyle(
		formatting,
		{ kind: "column", row: 0, column: 2 },
		{ fill: "#0000ff" },
	);
	const result = await readWorkbook(
		await buildWorkbook(book, {}, "blank.xlsx", {}, { Sheet1: formatting }),
		"blank.xlsx",
	);
	expect(baselineStyle(result, "Sheet1", "C1", 0, 2)).toMatchObject({
		color: "#AA0000",
		bold: true,
		fill: "#0000FF",
	});
	expect(baselineStyle(result, "Sheet1", "C3", 2, 2)).toMatchObject({
		color: "#009900",
		fontFamily: "Georgia",
		fill: "#0000FF",
	});
});
