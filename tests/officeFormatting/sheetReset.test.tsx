// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import type { WorkspaceHost } from "../../src/host/types";
import * as XLSX from "xlsx";
import resolveCellStyle, {
	applyCellStyle,
} from "../../src/office/sheetEditing/formatting";
import useSheetFormatting from "../../src/office/sheetEditing/useSheetFormatting";
import {
	baselineStyle,
	buildWorkbook,
	readWorkbook,
} from "../../src/office/sheetEditing/workbook";

const cell = { kind: "cell", row: 0, column: 0 } as const;

test("resets imported text and fills at cell, row and column scope through export and reopen", async () => {
	const initial = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(
		initial,
		XLSX.utils.aoa_to_sheet([
			["A", "B"],
			[3, 4],
		]),
		"Sheet1",
	);
	let formatting = applyCellStyle(
		undefined,
		{ ...cell, kind: "row" },
		{ fill: "#fde047", color: "#dc2626" },
	);
	formatting = applyCellStyle(
		formatting,
		{ ...cell, kind: "column" },
		{ fill: "#2563eb" },
	);
	const book = await readWorkbook(
		await buildWorkbook(initial, {}, "Test.xlsx", {}, { Sheet1: formatting }),
		"Test.xlsx",
	);
	expect(baselineStyle(book, "Sheet1", "A1", 0, 0)).toMatchObject({
		color: "#DC2626",
		fill: "#2563EB",
	});
	let reset = applyCellStyle(undefined, cell, { fill: null, color: null });
	reset = applyCellStyle(reset, { ...cell, kind: "row" }, { fill: null });
	reset = applyCellStyle(reset, { ...cell, kind: "column" }, { fill: null });
	const recovered = JSON.parse(JSON.stringify(reset));
	expect(
		resolveCellStyle(
			baselineStyle(book, "Sheet1", "A1", 0, 0),
			recovered,
			0,
			0,
		),
	).toMatchObject({ fill: null, color: null });
	const reopened = await readWorkbook(
		await buildWorkbook(book, {}, "Test.xlsx", {}, { Sheet1: recovered }),
		"Test.xlsx",
	);
	expect(baselineStyle(reopened, "Sheet1", "A1", 0, 0).color).toBeUndefined();
	for (const [address, row, column] of [
		["A1", 0, 0],
		["B1", 0, 1],
		["A2", 1, 0],
	] as const)
		expect(
			baselineStyle(reopened, "Sheet1", address, row, column).fill,
		).toBeUndefined();
	expect(baselineStyle(reopened, "Sheet1", "B1", 0, 1).color).toBe("#DC2626");
	expect(reopened.Sheets.Sheet1.A2.v).toBe(3);
});

test("distinguishes reset from cancellation and commits it through formatting history", async () => {
	const hostElement = document.createElement("div");
	hostElement.style.setProperty("--primary-text", "#eeeeee");
	const colorWithReset = vi.fn().mockResolvedValue(null);
	const onChange = vi.fn();
	const host = {
		root: hostElement.attachShadow({ mode: "open" }),
		isActive: () => true,
		dialogs: { colorWithReset },
	} as unknown as WorkspaceHost;
	const formatting = {
		Sheet1: applyCellStyle(undefined, cell, {
			color: "#dc2626",
			fill: "#fde047",
		}),
	};
	const { result } = renderHook(() =>
		useSheetFormatting({
			host,
			sheetName: "Sheet1",
			row: 0,
			column: 0,
			disabled: false,
			formatting,
			beforeAction: () => true,
			onChange,
		}),
	);
	await result.current.actions["text-color"]();
	expect(onChange).not.toHaveBeenCalled();
	colorWithReset.mockResolvedValue(undefined);
	await result.current.actions["text-color"]();
	expect(colorWithReset).toHaveBeenLastCalledWith(
		"#dc2626",
		expect.objectContaining({
			clearLabel: "Automatic text color",
			cleared: false,
		}),
	);
	expect(onChange.mock.calls[0][0].Sheet1.cells["0:0"].style).toMatchObject({
		color: null,
		fill: "#fde047",
	});
	await result.current.actions["fill-color"]();
	expect(onChange.mock.calls[1][0].Sheet1.cells["0:0"].style).toMatchObject({
		color: "#dc2626",
		fill: null,
	});
});
