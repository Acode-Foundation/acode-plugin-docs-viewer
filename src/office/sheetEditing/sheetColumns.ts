import { columnLayout } from "../sheetDimensions";
import type * as XLSX from "xlsx";

export const SHEET_COLUMN_LIMIT = 16384;
const indices = [...Array(SHEET_COLUMN_LIMIT).keys()];

export default function sheetColumns(
	columns: XLSX.ColInfo[] | undefined,
	overrides: Record<number, number> | undefined,
	defaultWidth: number,
) {
	const widths = columnLayout(indices, columns, overrides, 0, defaultWidth);
	const offsets = [0];
	for (const width of widths) offsets.push(offsets[offsets.length - 1] + width);
	return {
		widths,
		offsets,
		total: offsets[SHEET_COLUMN_LIMIT],
		window,
		columnAt,
	};

	function columnAt(left: number) {
		let low = 0;
		let high = SHEET_COLUMN_LIMIT - 1;
		while (low < high) {
			const middle = Math.ceil((low + high) / 2);
			if (offsets[middle] <= left) low = middle;
			else high = middle - 1;
		}
		return low;
	}
	function window(left: number, available: number) {
		const start = Math.max(0, columnAt(Math.max(0, left - 52)) - 2);
		const end = Math.min(SHEET_COLUMN_LIMIT, columnAt(left + available) + 3);
		return {
			columns: indices.slice(start, end),
			widths: widths.slice(start, end),
			before: offsets[start],
			after: offsets[SHEET_COLUMN_LIMIT] - offsets[end],
		};
	}
}
