import type { PdfPageState } from "types/pdf";
import {
	getDropTargetIndex,
	getNearestPageId,
	getSortableMoveTargetIndex,
	orderSelectedPageIds,
} from "../pdfPageOrganizer";

const pages: PdfPageState[] = [
	{
		id: "a",
		sourceId: "source-primary",
		sourceIndex: 0,
		rotation: 0,
		width: 600,
		height: 800,
	},
	{
		id: "b",
		sourceId: "source-primary",
		sourceIndex: 1,
		rotation: 0,
		width: 600,
		height: 800,
	},
	{
		id: "c",
		sourceId: "source-primary",
		sourceIndex: 2,
		rotation: 0,
		width: 600,
		height: 800,
	},
	{
		id: "d",
		sourceId: "source-primary",
		sourceIndex: 3,
		rotation: 0,
		width: 600,
		height: 800,
	},
];

test("orders organizer selection by document order", () => {
	expect(orderSelectedPageIds(pages, ["d", "missing", "b"])).toEqual([
		"b",
		"d",
	]);
});

test("calculates drag insertion points", () => {
	expect(getDropTargetIndex(pages, "b", "d")).toBe(4);
	expect(getDropTargetIndex(pages, "c", "a")).toBe(0);
	expect(getDropTargetIndex(pages, "b", "b")).toBeUndefined();
	expect(getSortableMoveTargetIndex(1, 3)).toBe(4);
	expect(getSortableMoveTargetIndex(2, 0)).toBe(0);
	expect(getSortableMoveTargetIndex(2, 2)).toBeUndefined();
});

test("keeps current page identity or chooses the nearest survivor", () => {
	expect(getNearestPageId(pages, [pages[0], pages[2], pages[3]], "c")).toBe(
		"c",
	);
	expect(getNearestPageId(pages, [pages[0], pages[2], pages[3]], "b")).toBe(
		"c",
	);
	expect(getNearestPageId(pages, [pages[0], pages[1], pages[2]], "d")).toBe(
		"c",
	);
});
