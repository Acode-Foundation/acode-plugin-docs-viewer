import type { CellStyle, SheetFormatting, SheetSelection } from "./types";

export default function resolveCellStyle(
	baseline: CellStyle,
	formatting: SheetFormatting | undefined,
	row: number,
	column: number,
): CellStyle {
	const result = { ...baseline };
	const orders: Partial<Record<keyof CellStyle, number>> = {};
	for (const patch of [
		formatting?.columns[column],
		formatting?.rows[row],
		formatting?.cells[`${row}:${column}`],
	]) {
		if (!patch) continue;
		for (const property of Object.keys(patch.style) as Array<keyof CellStyle>) {
			const order = patch.orders[property] ?? 0;
			if (order >= (orders[property] ?? -1)) {
				Object.assign(result, { [property]: patch.style[property] });
				orders[property] = order;
			}
		}
	}
	return result;
}

export function applyCellStyle(
	formatting: SheetFormatting | undefined,
	selection: SheetSelection,
	style: CellStyle,
): SheetFormatting {
	const previous = formatting ?? { order: 0, cells: {}, rows: {}, columns: {} };
	const key =
		selection.kind === "row"
			? String(selection.row)
			: selection.kind === "column"
				? String(selection.column)
				: `${selection.row}:${selection.column}`;
	const bucket =
		selection.kind === "row"
			? "rows"
			: selection.kind === "column"
				? "columns"
				: "cells";
	const order = previous.order + 1;
	const patch = previous[bucket][key];
	const orders = {
		...patch?.orders,
		...Object.fromEntries(
			Object.keys(style).map((property) => [property, order]),
		),
	};
	return {
		...previous,
		order,
		[bucket]: {
			...previous[bucket],
			[key]: { style: { ...patch?.style, ...style }, orders },
		},
	};
}
