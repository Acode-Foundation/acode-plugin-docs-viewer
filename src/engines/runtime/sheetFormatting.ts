import type { ICellData, IStyleData, Nullable } from "@univerjs/core";

export function formatSheetRange(
	range: {
		getCellDatas(): Nullable<ICellData>[][];
		setValues(cells: ICellData[][]): unknown;
	},
	style: IStyleData,
) {
	// Univer 0.25.1 replays style-only mutations as value edits on Redo,
	// clearing formulas. Supply cell contents through its normal value command
	// so history retains them; the engine merges only the supplied style fields.
	range.setValues(
		range
			.getCellDatas()
			.map((row) =>
				row.map((cell) => ({ ...structuredClone(cell), s: { ...style } })),
			),
	);
}
