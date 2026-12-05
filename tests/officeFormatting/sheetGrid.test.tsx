// @vitest-environment jsdom
import { act, fireEvent, renderHook } from "@testing-library/react";
import { installSheetResize } from "../../src/office/sheetResize";
import * as XLSX from "xlsx";
import sheetColumns, {
	SHEET_COLUMN_LIMIT,
} from "../../src/office/sheetEditing/sheetColumns";
import useSheetColumns from "../../src/office/sheetEditing/useSheetColumns";
import {
	buildWorkbook,
	readWorkbook,
} from "../../src/office/sheetEditing/workbook";

test("virtualizes the entire column range using imported and resized widths", () => {
	const geometry = sheetColumns([{ wpx: 160 }], { 30: 220 }, 100);
	expect(geometry.widths).toHaveLength(SHEET_COLUMN_LIMIT);
	expect(geometry.offsets[31]).toBe(3280);
	const first = geometry.window(0, 400);
	expect(first.columns[0]).toBe(0);
	expect(first.columns.length).toBeLessThan(10);
	const middle = geometry.window(geometry.offsets[30], 400);
	expect(middle.columns).toContain(30);
	expect(middle.widths[middle.columns.indexOf(30)]).toBe(220);
	expect(
		middle.before +
			middle.widths.reduce((sum, width) => sum + width, 0) +
			middle.after,
	).toBe(geometry.total);
	const end = geometry.window(geometry.total - 400, 400);
	expect(XLSX.utils.encode_col(end.columns[end.columns.length - 1])).toBe(
		"XFD",
	);
	expect(end.after).toBe(0);
});

test("scrolls beyond the old column page, reveals distant cells at zoom, and restores legacy positions", () => {
	vi.useFakeTimers();
	const viewport = document.createElement("div");
	Object.defineProperty(viewport, "clientWidth", { value: 400 });
	document.body.append(viewport);
	const grid = { current: viewport };
	const sheet = {};
	const restore = { column: 2, left: 20 };
	const { result, unmount } = renderHook(() =>
		useSheetColumns({
			grid,
			sheet,
			defaultWidth: 100,
			available: 400,
			scale: 0.5,
			restore,
		}),
	);
	act(() => vi.advanceTimersByTime(20));
	expect(viewport.scrollLeft).toBe(3020);
	expect(result.current.columns).toContain(60);
	act(() => {
		viewport.scrollLeft = 5000;
		fireEvent.scroll(viewport);
		vi.advanceTimersByTime(20);
	});
	expect(result.current.columns).toContain(100);
	expect(result.current.columns.length).toBeLessThan(16);
	act(() => result.current.revealColumn(16383));
	expect(result.current.columns.at(-1)).toBe(16383);
	expect(viewport.scrollLeft).toBe((1638400 + 52) * 0.5 - 400);
	unmount();
	viewport.remove();
	vi.useRealTimers();
});

test("touch and mouse edge drags resize immediately, account for zoom, and cancel on a second touch", () => {
	vi.useFakeTimers();
	const owner = document.createElement("div");
	document.body.append(owner);
	const root = owner.attachShadow({ mode: "open" });
	root.innerHTML =
		'<div><table><tr><th><span data-sheet-resize="column" data-index="2"></span></th></tr></table></div>';
	const viewport = root.firstElementChild as HTMLElement;
	Object.defineProperties(viewport, {
		clientWidth: { value: 400 },
		clientHeight: { value: 500 },
	});
	const handle = root.querySelector("span") as HTMLElement;
	vi.spyOn(
		handle.parentElement as HTMLElement,
		"getBoundingClientRect",
	).mockReturnValue(new DOMRect(0, 0, 50, 17));
	const preview = vi.fn();
	const commit = vi.fn();
	const revision = {};
	const dispose = installSheetResize({
		viewport,
		available: () => true,
		revision: () => revision,
		scale: () => 0.5,
		preview,
		commit,
	});
	const touch = (type: string, x: number, y = 10, count = 1) => {
		const event = new Event(type, {
			bubbles: true,
			composed: true,
			cancelable: true,
		});
		Object.assign(event, {
			touches:
				type === "touchend"
					? []
					: Array.from({ length: count }, () => ({ clientX: x, clientY: y })),
			changedTouches: [{ clientX: x, clientY: y }],
		});
		handle.dispatchEvent(event);
		return event;
	};
	expect(touch("touchstart", 50).defaultPrevented).toBe(true);
	touch("touchmove", 70);
	act(() => vi.advanceTimersByTime(20));
	expect(preview).toHaveBeenLastCalledWith({
		axis: "column",
		index: 2,
		size: 140,
	});
	expect(commit).not.toHaveBeenCalled();
	touch("touchend", 70);
	expect(commit).toHaveBeenLastCalledWith({
		axis: "column",
		index: 2,
		size: 140,
	});
	commit.mockClear();
	handle.dataset.sheetResize = "row";
	touch("touchstart", 50);
	touch("touchmove", 50, 30);
	touch("touchend", 50, 30);
	expect(commit).toHaveBeenLastCalledWith({ axis: "row", index: 2, size: 74 });
	commit.mockClear();
	touch("touchstart", 50);
	touch("touchstart", 50, 10, 2);
	touch("touchend", 70);
	expect(commit).not.toHaveBeenCalled();
	for (const [type, clientY] of [
		["pointerdown", 10],
		["pointermove", 20],
		["pointerup", 20],
	] as const) {
		const event = new MouseEvent(type, {
			bubbles: true,
			composed: true,
			cancelable: true,
			clientX: 50,
			clientY,
			button: 0,
		});
		Object.assign(event, { pointerType: "mouse", pointerId: 1 });
		handle.dispatchEvent(event);
	}
	expect(commit).toHaveBeenLastCalledWith({ axis: "row", index: 2, size: 54 });
	dispose();
	owner.remove();
	vi.useRealTimers();
});

test("preserves far-column edits and dragged dimensions through save and reopen", async () => {
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(
		book,
		XLSX.utils.aoa_to_sheet([["Start"]]),
		"Sheet1",
	);
	const bytes = await buildWorkbook(
		book,
		{ Sheet1: { XFD1: { input: "Last column" } } },
		"Grid.xlsx",
		{ Sheet1: { columns: { 16383: 180 }, rows: { 0: 60 } } },
	);
	const reopened = await readWorkbook(bytes, "Grid.xlsx");
	expect(reopened.Sheets.Sheet1.XFD1.v).toBe("Last column");
	expect(reopened.Sheets.Sheet1["!cols"]?.[16383].wpx).toBeCloseTo(180, 0);
	expect(reopened.Sheets.Sheet1["!rows"]?.[0].hpt).toBe(45);
});
