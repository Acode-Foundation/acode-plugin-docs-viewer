// @vitest-environment jsdom
import * as XLSX from "xlsx";
import JSZip from "jszip";
import {
	rowGeometry,
	rowSize,
	columnLayout,
	sameSpreadsheetContent,
	setDimension,
} from "../src/office/sheetDimensions";
import {
	buildWorkbook,
	readWorkbook,
	cellValue,
	cellInput,
} from "../src/office/sheets";
it("exports all worksheets, typed cells, formulas and notes without mutating the source", async () => {
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(
		book,
		XLSX.utils.aoa_to_sheet([
			["code", "amount"],
			["0012", 12],
		]),
		"One",
	);
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[44]]), "Two");
	const bytes = await buildWorkbook(book, {
		One: { B2: { input: "=2+3", note: "Review total" } },
	});
	const result = await readWorkbook(bytes);
	expect(result.SheetNames).toEqual(["One", "Two"]);
	expect(result.Sheets.One.A2.v).toBe("0012");
	expect(result.Sheets.One.B2.f).toBe("2+3");
	expect(result.Sheets.One.B2.c?.[0].t).toBe("Review total");
	expect(result.Sheets.Two.A1.v).toBe(44);
	expect(book.Sheets.One.B2.v).toBe(12);
	const archive = await JSZip.loadAsync(bytes);
	expect(await archive.file("xl/workbook.xml")!.async("string")).toContain(
		'fullCalcOnLoad="1"',
	);
});

it("uses sparse variable row offsets and exact custom columns independently of visible cells", () => {
	const rows = rowGeometry([{ hpt: 36, hpx: 36 }], {
		99: 100,
		10000: 24,
		1048575: 546,
	});
	expect(rows.height(0)).toBe(48);
	expect(rows.offset(100)).toBe(100 * 34 + 14 + 66);
	for (const index of [0, 99, 100, 10000, 20000, 1048575]) {
		expect(rows.rowAt(rows.offset(index) + 4)).toBe(index);
	}
	expect(columnLayout([0, 1, 2], [{ wpx: 120 }], { 1: 200 }, 500, 90)).toEqual([
		120, 200, 128,
	]);
	expect(columnLayout([0, 1], undefined, { 0: 120, 1: 200 }, 500, 90)).toEqual([
		120, 200,
	]);
});

it.each(["xlsx", "xls", "ods", "csv", "tsv"])(
	"writes only supported %s dimensions and preserves the loaded baseline",
	async (ext) => {
		const book = XLSX.utils.book_new();
		const sheet = XLSX.utils.aoa_to_sheet([["Original", 12]]);
		sheet["!cols"] = [{ wpx: 80, width: 13.33, wch: 12.5, level: 1 }];
		sheet["!rows"] = [{ hpx: 24, hpt: 18, level: 1 }];
		XLSX.utils.book_append_sheet(book, sheet, "Data");
		const snapshot = () =>
			JSON.stringify(book, (key, value) => (key === "w" ? undefined : value));
		const original = snapshot();
		const sizes = { Data: { columns: { 0: 144 }, rows: { 0: 72, 150: 48 } } };
		const bytes = await buildWorkbook(book, {}, `test.${ext}`, sizes);
		const reopened = await readWorkbook(bytes, `test.${ext}`);
		const saved = reopened.Sheets[reopened.SheetNames[0]];
		expect(saved.A1.v).toBe("Original");
		expect(snapshot()).toBe(original);
		if (ext === "xlsx" || ext === "xls") {
			expect(saved["!cols"]?.[0].wpx).toBe(144);
			expect(saved["!cols"]?.[0].level).toBe(1);
		}
		if (ext === "xlsx") {
			expect(rowSize(saved["!rows"]?.[0])).toBe(72);
			expect(rowSize(saved["!rows"]?.[150])).toBe(48);
			expect(saved["!ref"]).toBe("A1:B1");
			const zip = await JSZip.loadAsync(bytes);
			expect(
				await zip.file("xl/worksheets/sheet1.xml")!.async("string"),
			).toMatch(/ht="54"/);
		}
		const initial = { cells: {}, dimensions: {} };
		const resized = setDimension(initial, "Data", "row", 0, 72, 24);
		expect(sameSpreadsheetContent(initial, resized, `test.${ext}`)).toBe(
			ext !== "xlsx",
		);
		expect(
			sameSpreadsheetContent(
				initial,
				{ cells: {}, dimensions: sizes },
				`test.${ext}`,
			),
		).toBe(!["xlsx", "xls"].includes(ext));
		expect(setDimension(resized, "Data", "row", 0, 24, 24)).toEqual(initial);
	},
);
it("retains a date when only its note is edited", async () => {
	const book = XLSX.utils.book_new();
	const date = new Date("2026-09-10T00:00:00Z");
	XLSX.utils.book_append_sheet(
		book,
		{ A1: { t: "d", v: date, z: "yyyy-mm-dd" }, "!ref": "A1" },
		"Dates",
	);
	const saved = await readWorkbook(
		await buildWorkbook(book, { Dates: { A1: { note: "Due date" } } }),
	);
	expect(saved.Sheets.Dates.A1.v).toEqual(date);
	expect(saved.Sheets.Dates.A1.c?.[0].t).toBe("Due date");
});
it("retains XLSX protection while excluding protected and read-only dimensions from file content", async () => {
	const book = XLSX.utils.book_new();
	for (const name of ["Locked", "Editable"]) {
		const sheet = XLSX.utils.aoa_to_sheet([[name]]);
		sheet["!cols"] = [{ wpx: 80 }];
		sheet["!rows"] = [{ hpt: 18 }];
		XLSX.utils.book_append_sheet(book, sheet, name);
	}
	book.Sheets.Locked["!protect"] = { password: "test" };
	const zip = await JSZip.loadAsync(
		XLSX.write(book, { type: "array", bookType: "xlsx" }),
	);
	const protection =
		'<sheetProtection sheet="1" algorithmName="SHA-512" hashValue="c3ludGhldGlj" saltValue="dGVzdA==" spinCount="100000" formatColumns="0"/>';
	const source = (
		await zip.file("xl/worksheets/sheet1.xml")!.async("string")
	).replace(/<sheetProtection\b[^>]*\/>/, protection);
	// Protection follows relationships, not part filenames or worksheet position.
	zip.remove("xl/worksheets/sheet1.xml");
	zip.file("xl/worksheets/locked.xml", source);
	zip.file(
		"xl/_rels/workbook.xml.rels",
		(await zip.file("xl/_rels/workbook.xml.rels")!.async("string")).replace(
			"worksheets/sheet1.xml",
			"worksheets/locked.xml",
		),
	);
	const loaded = await readWorkbook(
		await zip.generateAsync({ type: "arraybuffer" }),
	);
	expect(loaded.Sheets.Locked["!protect"]).toBeTruthy();
	expect(loaded.Sheets.Editable["!protect"]).toBeUndefined();
	const original = { cells: {}, dimensions: {} };
	const dimensions = { Locked: { rows: { 0: 72 }, columns: { 0: 144 } } };
	const access = { sheets: loaded.Sheets };
	expect(
		sameSpreadsheetContent(
			original,
			{ cells: {}, dimensions },
			"test.xlsx",
			access,
		),
	).toBe(true);
	const all = {
		...dimensions,
		Editable: { rows: { 0: 72 }, columns: { 0: 144 } },
	};
	expect(
		sameSpreadsheetContent(
			original,
			{ cells: {}, dimensions: all },
			"test.xlsx",
			access,
		),
	).toBe(false);
	expect(
		sameSpreadsheetContent(
			original,
			{ cells: {}, dimensions: all },
			"test.xlsx",
			{ ...access, readOnly: true },
		),
	).toBe(true);
	expect(
		sameSpreadsheetContent(
			original,
			{ cells: { Editable: { A1: { input: "Draft" } } }, dimensions: all },
			"test.xlsx",
			{ ...access, readOnly: true },
		),
	).toBe(false);
	const bytes = await buildWorkbook(
		loaded,
		{ Editable: { A1: { input: "Changed" } } },
		"test.xlsx",
		all,
	);
	const reopened = await readWorkbook(bytes);
	expect(reopened.Sheets.Locked["!cols"]?.[0].wpx).toBe(80);
	expect(rowSize(reopened.Sheets.Locked["!rows"]?.[0])).toBe(24);
	expect(reopened.Sheets.Locked.A1.v).toBe("Locked");
	expect(reopened.Sheets.Editable["!cols"]?.[0].wpx).toBe(144);
	expect(rowSize(reopened.Sheets.Editable["!rows"]?.[0])).toBe(72);
	expect(reopened.Sheets.Editable.A1.v).toBe("Changed");
	const saved = await JSZip.loadAsync(bytes);
	const xml = new DOMParser().parseFromString(
		await saved.file("xl/worksheets/sheet1.xml")!.async("string"),
		"application/xml",
	);
	const node = xml.getElementsByTagNameNS("*", "sheetProtection")[0];
	expect(
		Object.fromEntries(
			[...node.attributes]
				.filter((a) => !a.name.startsWith("xmlns"))
				.map((a) => [a.name, a.value]),
		),
	).toEqual({
		sheet: "1",
		algorithmName: "SHA-512",
		hashValue: "c3ludGhldGlj",
		saltValue: "dGVzdA==",
		spinCount: "100000",
		formatColumns: "0",
	});
});
it("retains resized empty rows before the first populated cell without extending the used range", async () => {
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(
		book,
		{ B5: { t: "s", v: "Later" }, "!ref": "B5" },
		"Data",
	);
	const bytes = await buildWorkbook(book, {}, "test.xlsx", {
		Data: { rows: { 0: 64 } },
	});
	const result = await readWorkbook(bytes);
	expect(result.Sheets.Data["!ref"]).toBe("B5");
	expect(rowSize(result.Sheets.Data["!rows"]?.[0])).toBe(64);
});
it("preserves leading zeros and explicit text while recognizing numbers and booleans", () => {
	expect(cellValue("0012")).toEqual({ t: "s", v: "0012" });
	expect(cellValue("12.5")).toEqual({ t: "n", v: 12.5 });
	expect(cellValue("false")).toEqual({ t: "b", v: false });
	expect(cellInput({ t: "n", f: "SUM(A1:A2)", v: 8 })).toBe("=SUM(A1:A2)");
});
it.each(["xlsx", "xls", "ods", "csv", "tsv"])(
	"round-trips the %s writer",
	async (ext) => {
		const book = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(
			book,
			XLSX.utils.aoa_to_sheet([
				["Item", "Quantity"],
				["Café, tea\tbox", 2],
			]),
			"Data",
		);
		const result = await readWorkbook(
			await buildWorkbook(
				book,
				{ Data: { B2: { input: "7" } } },
				"sample." + ext,
			),
			"sample." + ext,
		);
		const sheet = result.Sheets[result.SheetNames[0]];
		expect(sheet.A2.v).toBe("Café, tea\tbox");
		expect(String(sheet.B2.v)).toBe("7");
	},
);
it.each(["xlsx", "ods"])("preserves %s formulas and comments", async (ext) => {
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[1, 2]]), "Data");
	const bytes = await buildWorkbook(
		book,
		{ Data: { A1: { input: "=B1+2", note: "Check total" } } },
		"sample." + ext,
	);
	const result = await readWorkbook(bytes);
	expect(result.Sheets.Data.A1.f).toBe("B1+2");
	expect(result.Sheets.Data.A1.c?.[0].t).toBe("Check total");
});

it("preserves XLS comments and rejects formula loss before writing", async () => {
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[1, 2]]), "Data");
	const result = await readWorkbook(
		await buildWorkbook(
			book,
			{ Data: { A1: { input: "7", note: "Check total" } } },
			"sample.xls",
		),
	);
	expect(result.Sheets.Data.A1.c?.[0].t).toBe("Check total");
	await expect(
		buildWorkbook(book, { Data: { A1: { input: "=B1+2" } } }, "sample.xls"),
	).rejects.toThrow(/cannot preserve formulas/);
});
