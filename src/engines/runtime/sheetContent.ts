import type { IWorkbookData, ICellData } from "@univerjs/core";

/** Saved values and structure only: formula results and view positions are transient. */
export function sheetContent(snapshot: IWorkbookData) {
	const style = (s: ICellData["s"]) =>
		typeof s === "string" ? snapshot.styles[s] : s;
	return defined(
		snapshot.sheetOrder.map((id) => {
			const sheet = snapshot.sheets[id];
			return {
				id,
				name: sheet.name,
				hidden: sheet.hidden,
				rowCount: sheet.rowCount,
				columnCount: sheet.columnCount,
				mergeData: sheet.mergeData,
				rowData: Object.fromEntries(
					Object.entries(sheet.rowData || {}).map(([r, row]) => [
						r,
						{ ...row, s: style(row?.s) },
					]),
				),
				columnData: Object.fromEntries(
					Object.entries(sheet.columnData || {}).map(([c, col]) => [
						c,
						{ ...col, s: style(col?.s) },
					]),
				),
				cells: Object.entries(sheet.cellData || {}).flatMap(([r, row]) =>
					Object.entries((row || {}) as Record<string, ICellData>).flatMap(
						([c, cell]) => {
							if (!cell) return [];
							const { f, v, p, custom, s } = cell;
							const value =
								p?.body?.dataStream?.replace(/\r\n$/, "") ?? v ?? null;
							return [
								[
									r,
									c,
									{ value: f || value, formula: !!f, style: style(s), custom },
								],
							];
						},
					),
				),
			};
		}),
	);
}

// Univer omits optional style keys when Undo restores a cell. Absence and
// undefined encode the same workbook content.
function defined(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(defined);
	if (value && typeof value === "object")
		return Object.fromEntries(
			Object.entries(value)
				.filter(([, v]) => v !== undefined)
				.map(([k, v]) => [k, defined(v)]),
		);
	return value;
}
