// @vitest-environment jsdom
import { parseXml, serializeXml } from "../../src/office/archive";
import { descendants, first } from "../../src/office/ooxml";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { applyCellStyle } from "../../src/office/sheetEditing/formatting";
import sheetDefinitions, {
	addSheet,
	moveSheet,
	renameSheet,
	rewriteSheetReferences,
	sheetFormula,
} from "../../src/office/sheetEditing/sheetCollection";
import {
	baselineStyle,
	buildWorkbook,
	readWorkbook,
	spreadsheetSaveName,
} from "../../src/office/sheetEditing/workbook";

const sheets = [
	{ id: "Sheet1", name: "Sheet1" },
	{ id: "Notes", name: "Notes" },
];

test("adds uniquely named sheets, validates renames, and moves without changing sheet identities", () => {
	const next = addSheet(sheets);
	expect(next[2].name).toBe("Sheet2");
	expect(renameSheet(next, "Sheet1", " Revenue ")[0]).toEqual({
		id: "Sheet1",
		name: "Revenue",
	});
	for (const name of ["notes", "", "Bad:Name", "'bad", "x".repeat(32)])
		expect(() => renameSheet(sheets, "Sheet1", name)).toThrow();
	expect(moveSheet(next, next[2].id, 0).map((sheet) => sheet.name)).toEqual([
		"Sheet2",
		"Sheet1",
		"Notes",
	]);
	expect(sheets).toHaveLength(2);
});

test("rewrites sheet formula references without touching strings or external workbooks", () => {
	const next = renameSheet(sheets, "Sheet1", "O'Brien");
	expect(
		rewriteSheetReferences(
			"SUM(Sheet1!A1,'Sheet1'!B2,\"Sheet1!A1\",[Other.xlsx]Sheet1!C3)",
			next,
		),
	).toBe(
		"SUM('O''Brien'!A1,'O''Brien'!B2,\"Sheet1!A1\",[Other.xlsx]Sheet1!C3)",
	);
	expect(rewriteSheetReferences("SUM(Sheet1:Notes!A1)", next)).toBe(
		"SUM('O''Brien:Notes'!A1)",
	);
});

test("edited formulas use displayed names even when a previous name is reused", () => {
	const renamed = renameSheet(
		renameSheet(sheets, "Sheet1", "Revenue"),
		"Notes",
		"Sheet1",
	);
	const stored = sheetFormula("=Sheet1!A1+Revenue!B2", renamed, true);
	expect(stored).toBe("='Notes'!A1+'Sheet1'!B2");
	expect(sheetFormula(stored, renamed)).toBe("='Sheet1'!A1+'Revenue'!B2");
	expect(addSheet(renameSheet(sheets, "Sheet1", "Revenue"))[2].name).toBe(
		"Sheet2",
	);
});

test("new sheets, renamed references, ordering, styles, comments, sizes and protected sheets survive export", async () => {
	const initial = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(
		initial,
		{ A1: { t: "n", v: 7 }, "!ref": "A1" },
		"Sheet1",
	);
	XLSX.utils.book_append_sheet(
		initial,
		{ A1: { t: "n", f: "Sheet1!A1+1" }, "!ref": "A1" },
		"Notes",
	);
	const zip = await JSZip.loadAsync(
		XLSX.write(initial, { type: "array", bookType: "xlsx" }),
	);
	const protectedXml = parseXml(
		await zip.file("xl/worksheets/sheet2.xml")!.async("string"),
	);
	const protection = protectedXml.createElementNS(
		protectedXml.documentElement.namespaceURI,
		"sheetProtection",
	);
	protection.setAttribute("sheet", "1");
	protection.setAttribute("password", "ABCD");
	first(protectedXml, "sheetData")!.after(protection);
	zip.file("xl/worksheets/sheet2.xml", serializeXml(protectedXml));
	const workbookXml = parseXml(
		await zip.file("xl/workbook.xml")!.async("string"),
	);
	const workbookProtection = workbookXml.createElementNS(
		workbookXml.documentElement.namespaceURI,
		"workbookProtection",
	);
	workbookProtection.setAttribute("workbookPassword", "1234");
	workbookProtection.setAttribute("lockStructure", "0");
	first(workbookXml, "workbookPr")!.after(workbookProtection);
	zip.file("xl/workbook.xml", serializeXml(workbookXml));
	const book = await readWorkbook(
		await zip.generateAsync({ type: "arraybuffer" }),
		"data.xlsx",
	);
	let next = addSheet(sheetDefinitions(book));
	const addedId = next[2].id;
	next = moveSheet(renameSheet(next, "Sheet1", "Revenue"), addedId, 0);
	const formatting = {
		[addedId]: applyCellStyle(
			undefined,
			{ kind: "row", row: 0, column: 0 },
			{ fill: "#ffee00", bold: true },
		),
	};
	const bytes = await buildWorkbook(
		book,
		{
			[addedId]: {
				A1: { input: "Report", note: "New note" },
				B1: { input: "=Sheet1!A1" },
			},
		},
		"data.xlsx",
		{ [addedId]: { columns: { 0: 150 } } },
		formatting,
		next,
	);
	const reopened = await readWorkbook(bytes, "data.xlsx");
	expect(reopened.SheetNames).toEqual(["Sheet2", "Revenue", "Notes"]);
	expect(reopened.Sheets.Sheet2.A1.v).toBe("Report");
	expect(reopened.Sheets.Sheet2.A1.c?.[0].t).toBe("New note");
	expect(reopened.Sheets.Sheet2.B1.f).toBe("'Revenue'!A1");
	expect(reopened.Sheets.Notes.A1.f).toBe("'Revenue'!A1+1");
	expect(reopened.Sheets.Sheet2["!cols"]?.[0].wpx).toBeCloseTo(150, 0);
	expect(baselineStyle(reopened, "Sheet2", "A1", 0, 0)).toMatchObject({
		fill: "#FFEE00",
		bold: true,
	});
	const saved = await JSZip.loadAsync(bytes);
	const xml = parseXml(
		await saved.file("xl/worksheets/sheet2.xml")!.async("string"),
	);
	expect(descendants(xml, "sheetProtection")[0].getAttribute("password")).toBe(
		"ABCD",
	);
	const outputWorkbook = parseXml(
		await saved.file("xl/workbook.xml")!.async("string"),
	);
	expect(
		first(outputWorkbook, "workbookProtection")?.getAttribute(
			"workbookPassword",
		),
	).toBe("1234");
	expect(book.SheetNames).toEqual(["Sheet1", "Notes"]);
	expect(spreadsheetSaveName("data.csv", {}, next)).toBe("data.xlsx");
});
