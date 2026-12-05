import type * as XLSX from "xlsx";
import equal from "fast-deep-equal";
import type { CellEdits } from "./sheets";

export const SHEET_ROW_LIMIT = 1048576;
export const DEFAULT_ROW_HEIGHT = 34;
export type DimensionAxis = "column" | "row";
export type Sizes = Record<number, number>;
export interface SheetDimensions {
	columns?: Sizes;
	rows?: Sizes;
}
export type WorkbookDimensions = Record<string, SheetDimensions>;
export interface SpreadsheetEdits {
	sheets?: import("./sheetEditing/sheetCollection").SheetDefinition[];
	formatting?: import("./sheetEditing/types").WorkbookFormatting;
	cells: CellEdits;
	dimensions: WorkbookDimensions;
}
export const dimensionLimits = {
	column: { min: 40, max: 1000 },
	row: { min: 24, max: 546 },
} as const;
const positive = (n: number | undefined): n is number =>
	typeof n === "number" && Number.isFinite(n) && n > 0;

export function columnSize(column?: XLSX.ColInfo) {
	if (positive(column?.wpx)) return column.wpx;
	const mdw = positive(column?.MDW) ? column.MDW : 6;
	if (positive(column?.width))
		return Math.floor((column.width + Math.round(128 / mdw) / 256) * mdw);
	if (positive(column?.wch)) return column.wch * mdw + 5;
}
export function rowSize(row?: XLSX.RowInfo) {
	// SheetJS's hpx conversion is not CSS's 96 pixels / 72 points.
	if (positive(row?.hpt)) return (row.hpt * 4) / 3;
	return positive(row?.hpx) ? row.hpx : undefined;
}
interface DimensionAccess {
	readOnly?: boolean;
	sheets?: XLSX.WorkBook["Sheets"];
}
export function persistentDimensions(
	sizes: WorkbookDimensions,
	name: string,
	access: DimensionAccess = {},
) {
	const xlsx = /\.xlsx$/i.test(name),
		xls = /\.xls$/i.test(name);
	const result: WorkbookDimensions = {};
	if (access.readOnly || (!xlsx && !xls)) return result;
	for (const [sheet, size] of Object.entries(sizes)) {
		if (
			access.sheets &&
			(!access.sheets[sheet] || access.sheets[sheet]["!protect"])
		)
			continue;
		const value: SheetDimensions = {};
		if (size.columns && Object.keys(size.columns).length)
			value.columns = size.columns;
		if (xlsx && size.rows && Object.keys(size.rows).length)
			value.rows = size.rows;
		if (Object.keys(value).length) result[sheet] = value;
	}
	return result;
}
export function sameSpreadsheetContent(
	a: SpreadsheetEdits,
	b: SpreadsheetEdits,
	name: string,
	access: DimensionAccess = {},
) {
	return (
		equal(a.cells, b.cells) &&
		equal(a.sheets, b.sheets) &&
		equal(a.formatting || {}, b.formatting || {}) &&
		equal(
			persistentDimensions(a.dimensions, name, access),
			persistentDimensions(b.dimensions, name, access),
		)
	);
}
export function setDimension(
	state: SpreadsheetEdits,
	sheet: string,
	axis: DimensionAxis,
	index: number,
	size: number,
	original: number,
): SpreadsheetEdits {
	const key = axis === "column" ? "columns" : "rows";
	const sizes = { ...state.dimensions[sheet]?.[key] };
	if (Math.abs(size - original) < 0.01) delete sizes[index];
	else sizes[index] = size;
	const next = { ...state.dimensions[sheet] };
	if (Object.keys(sizes).length) next[key] = sizes;
	else delete next[key];
	const dimensions = { ...state.dimensions };
	if (Object.keys(next).length) dimensions[sheet] = next;
	else delete dimensions[sheet];
	return { ...state, dimensions };
}

/** Sparse prefix sums keep distant navigation independent of worksheet row count. */
export function rowGeometry(rows?: XLSX.RowInfo[], overrides?: Sizes) {
	const sizes = new Map<number, number>();
	for (const key of Object.keys(rows || {})) {
		const size = rowSize(rows![Number(key)]);
		if (size !== undefined) sizes.set(Number(key), size);
	}
	for (const [key, size] of Object.entries(overrides || {})) {
		if (positive(size)) sizes.set(Number(key), size);
	}
	const indices = [...sizes.keys()]
		.filter((i) => Number.isInteger(i) && i >= 0 && i < SHEET_ROW_LIMIT)
		.sort((a, b) => a - b);
	const totals = [0];
	for (const index of indices)
		totals.push(
			totals[totals.length - 1] + sizes.get(index)! - DEFAULT_ROW_HEIGHT,
		);
	const height = (row: number) => sizes.get(row) ?? DEFAULT_ROW_HEIGHT;
	function offset(row: number) {
		let lo = 0,
			hi = indices.length;
		while (lo < hi) {
			const mid = (lo + hi) >>> 1;
			if (indices[mid] < row) lo = mid + 1;
			else hi = mid;
		}
		return row * DEFAULT_ROW_HEIGHT + totals[lo];
	}
	return withOffsets(height, offset, (indices[indices.length - 1] ?? -1) + 1);
}
function withOffsets(
	height: (row: number) => number,
	offset: (row: number) => number,
	end: number,
) {
	function rowAt(y: number) {
		let lo = 0,
			hi = SHEET_ROW_LIMIT - 1;
		while (lo < hi) {
			const mid = Math.ceil((lo + hi) / 2);
			if (offset(mid) <= y) lo = mid;
			else hi = mid - 1;
		}
		return lo;
	}
	return { height, offset, rowAt, end };
}
export type RowGeometry = ReturnType<typeof rowGeometry>;
export function previewRowSize(
	source: RowGeometry,
	index: number,
	size: number,
): RowGeometry {
	const delta = size - source.height(index);
	return withOffsets(
		(row) => (row === index ? size : source.height(row)),
		(row) => source.offset(row) + (row > index ? delta : 0),
		Math.max(source.end, index + 1),
	);
}

export function columnLayout(
	indices: number[],
	columns: XLSX.ColInfo[] | undefined,
	overrides: Sizes | undefined,
	available: number,
	defaultWidth: number,
) {
	const sizes = indices.map(
		(index) => overrides?.[index] ?? columnSize(columns?.[index]),
	);
	const automatic = sizes.filter((size) => size === undefined).length;
	const used = sizes.reduce<number>(
		(sum, size) => sum + (size ?? defaultWidth),
		52,
	);
	const extra = automatic ? Math.max(0, available - used) / automatic : 0;
	return sizes.map((size) => size ?? defaultWidth + extra);
}
