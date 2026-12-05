import ExcelJS from "exceljs";
import type { IWorkbookData, ICellData, IStyleData } from "@univerjs/core";

const copy = <T>(value: T): T =>
	value == null ? value : structuredClone(value);
const rgb = (color?: Partial<ExcelJS.Color>) =>
	color?.argb ? "#" + color.argb.slice(-6) : undefined;
const borderNames = [
	undefined,
	"thin",
	"hair",
	"dotted",
	"dashed",
	"dashDot",
	"dashDotDot",
	"double",
	"medium",
	"mediumDashed",
	"mediumDashDot",
	"mediumDashDotDot",
	"slantDashDot",
	"thick",
] as const;
const align = [
	undefined,
	"left",
	"center",
	"right",
	"justify",
	undefined,
	"distributed",
] as const;
const vertical = [undefined, "top", "middle", "bottom"] as const;
export function importStyle(style: Partial<ExcelJS.Style>): IStyleData {
	const { font = {}, alignment = {}, fill, border = {} } = style;
	const result: IStyleData = {
		ff: font.name,
		fs: font.size,
		bl: font.bold ? 1 : 0,
		it: font.italic ? 1 : 0,
		ul: { s: font.underline ? 1 : 0 },
		st: { s: font.strike ? 1 : 0 },
		cl: rgb(font.color) ? { rgb: rgb(font.color) } : undefined,
		n: style.numFmt ? { pattern: style.numFmt } : undefined,
		ht: Math.max(
			0,
			align.indexOf(alignment.horizontal as (typeof align)[number]),
		),
		vt: Math.max(
			0,
			vertical.indexOf(alignment.vertical as (typeof vertical)[number]),
		),
		tb: alignment.wrapText ? 3 : 1,
		tr:
			typeof alignment.textRotation === "number"
				? { a: alignment.textRotation }
				: alignment.textRotation === "vertical"
					? { a: 0, v: 1 }
					: undefined,
	};
	if (fill?.type === "pattern" && fill.pattern === "solid" && rgb(fill.fgColor))
		result.bg = { rgb: rgb(fill.fgColor) };
	const bd: NonNullable<IStyleData["bd"]> = {};
	for (const [target, key] of [
		["t", "top"],
		["r", "right"],
		["b", "bottom"],
		["l", "left"],
	] as const) {
		const edge = border[key];
		if (edge?.style)
			bd[target] = {
				s: Math.max(1, borderNames.indexOf(edge.style)),
				cl: { rgb: rgb(edge.color) || "#000000" },
			};
	}
	if (Object.keys(bd).length) result.bd = bd;
	return result;
}
function exportStyle(
	style: IStyleData | undefined,
	original: Partial<ExcelJS.Style> = {},
): Partial<ExcelJS.Style> {
	const result = copy(original);
	if (!style) return result;
	const before = importStyle(original);
	const changed = (key: keyof IStyleData) =>
		JSON.stringify(style[key] ?? null) !== JSON.stringify(before[key] ?? null);
	result.font ||= {};
	result.alignment ||= {};
	if (changed("ff")) result.font.name = style.ff || undefined;
	if (changed("fs")) result.font.size = style.fs;
	if (changed("bl")) result.font.bold = !!style.bl;
	if (changed("it")) result.font.italic = !!style.it;
	if (changed("ul")) result.font.underline = style.ul?.s ? "single" : false;
	if (changed("st")) result.font.strike = !!style.st?.s;
	if (changed("cl"))
		result.font.color = style.cl?.rgb
			? { argb: "FF" + style.cl.rgb.replace("#", "") }
			: undefined;
	if (changed("n")) result.numFmt = style.n?.pattern || "General";
	if (changed("ht")) result.alignment.horizontal = align[style.ht || 0];
	if (changed("vt")) result.alignment.vertical = vertical[style.vt || 0];
	if (changed("tb")) result.alignment.wrapText = style.tb === 3;
	if (changed("tr"))
		result.alignment.textRotation = style.tr?.v ? "vertical" : style.tr?.a || 0;
	if (changed("bg"))
		result.fill = style.bg?.rgb
			? {
					type: "pattern",
					pattern: "solid",
					fgColor: { argb: "FF" + style.bg.rgb.replace("#", "") },
				}
			: { type: "pattern", pattern: "none" };
	if (changed("bd")) {
		result.border = {};
		for (const [side, key] of [
			["t", "top"],
			["r", "right"],
			["b", "bottom"],
			["l", "left"],
		] as const) {
			const edge = style.bd?.[side];
			if (edge)
				result.border[key] = {
					style: borderNames[edge.s] || "thin",
					color: { argb: "FF" + (edge.cl.rgb || "#000000").replace("#", "") },
				};
		}
	}
	return result;
}
const rowStyle = (row: ExcelJS.Row): Partial<ExcelJS.Style> => ({
	font: row.font,
	fill: row.fill,
	border: row.border,
	alignment: row.alignment,
	numFmt: row.numFmt,
	protection: row.protection,
});
const serialDate = (date: Date, date1904: boolean) =>
	date.getTime() / 86400000 + 25569 - (date1904 ? 1462 : 0);
export interface WorkbookImport {
	data: IWorkbookData;
	source: ArrayBuffer;
}
/** ExcelJS owns XLSX parsing/writing. Original style metadata travels with cells on structural edits. */
export async function importWorkbook(
	bytes: ArrayBuffer,
	name: string,
): Promise<WorkbookImport> {
	const book = new ExcelJS.Workbook();
	await book.xlsx.load(bytes);
	if (book.worksheets.length === 0 || book.worksheets.length > 100)
		throw Error("Unsupported worksheet count.");
	const sheets: IWorkbookData["sheets"] = {};
	for (const sheet of book.worksheets) {
		if (sheet.rowCount > 100000 || sheet.columnCount > 16384)
			throw Error("This worksheet is too large for direct editing.");
		const id = "sheet-" + sheet.id,
			cellData: NonNullable<IWorkbookData["sheets"][string]["cellData"]> = {},
			rowData: NonNullable<IWorkbookData["sheets"][string]["rowData"]> = {},
			columnData: NonNullable<IWorkbookData["sheets"][string]["columnData"]> =
				{};
		sheet.eachRow({ includeEmpty: true }, (row, r) => {
			if (
				row.height ||
				row.hidden ||
				Object.values(rowStyle(row)).some(Boolean)
			)
				rowData[r - 1] = {
					h: row.height ? (row.height * 4) / 3 : undefined,
					hd: row.hidden ? 1 : 0,
					s: importStyle(rowStyle(row)),
					custom: {
						excelRow: {
							height: row.height,
							style: copy(rowStyle(row)),
							outlineLevel: row.outlineLevel,
						},
					},
				};
			row.eachCell({ includeEmpty: true }, (cell, c) => {
				if (cell.type === ExcelJS.ValueType.Merge) return;
				if (cell.value == null && !Object.keys(cell.style).length && !cell.note)
					return;
				if (
					cell.type === ExcelJS.ValueType.RichText ||
					cell.type === ExcelJS.ValueType.Hyperlink
				)
					throw Error(
						"Rich text and hyperlinks are read-only in this workbook editor.",
					);
				const val =
					cell.type === ExcelJS.ValueType.Formula ? cell.result : cell.value;
				const v =
					val instanceof Date
						? serialDate(val, !!book.properties.date1904)
						: typeof val === "object" && val && "error" in val
							? val.error
							: val;
				(cellData[r - 1] ||= {})[c - 1] = {
					v: v as ICellData["v"],
					t: typeof v === "number" ? 2 : typeof v === "boolean" ? 3 : 1,
					f: cell.formula ? "=" + cell.formula : undefined,
					s: importStyle(cell.style),
					custom: {
						excelStyle: copy(cell.style),
						excelNote: copy(cell.note),
						excelError:
							cell.type === ExcelJS.ValueType.Error
								? copy(cell.value)
								: undefined,
					},
				};
			});
		});
		sheet.columns.forEach((col, c) => {
			if (col.width || col.hidden || Object.keys(col.style || {}).length)
				columnData[c] = {
					w: col.width ? col.width * 7 + 5 : undefined,
					hd: col.hidden ? 1 : 0,
					s: importStyle(col.style || {}),
					custom: {
						excelColumn: {
							width: col.width,
							style: copy(col.style),
							outlineLevel: col.outlineLevel,
						},
					},
				};
		});
		const mergeData = (sheet.model.merges || []).map((range) => {
			const [start, end] = range.split(":");
			const a = sheet.getCell(start),
				b = sheet.getCell(end || start);
			return {
				startRow: +a.row - 1,
				startColumn: +a.col - 1,
				endRow: +b.row - 1,
				endColumn: +b.col - 1,
			};
		});
		sheets[id] = {
			id,
			name: sheet.name,
			rowCount: Math.max(100, sheet.rowCount + 20),
			columnCount: Math.max(26, sheet.columnCount + 5),
			cellData,
			rowData,
			columnData,
			mergeData,
			hidden: sheet.state === "visible" ? 0 : 1,
			defaultRowHeight: ((sheet.properties.defaultRowHeight || 15) * 4) / 3,
			defaultColumnWidth: 64,
			custom: { excelId: sheet.id },
			showGridlines: sheet.views?.[0]?.showGridLines === false ? 0 : 1,
		};
	}
	return {
		source: bytes,
		data: {
			id: "workbook",
			name,
			appVersion: "0.25.1",
			locale: "enUS" as IWorkbookData["locale"],
			sheetOrder: Object.keys(sheets),
			sheets,
			styles: {},
		},
	};
}
export async function exportWorkbook(
	snapshot: IWorkbookData,
	name: string,
	source: ArrayBuffer,
): Promise<ArrayBuffer> {
	if (!/\.xlsx$/i.test(name))
		throw Error("Keep the .xlsx extension for this workbook.");
	if (!snapshot.sheetOrder.length)
		throw Error("A workbook must contain a worksheet.");
	const original = new ExcelJS.Workbook();
	await original.xlsx.load(source);
	const book = new ExcelJS.Workbook();
	book.creator = original.creator;
	book.created = original.created;
	book.lastModifiedBy = original.lastModifiedBy;
	book.modified = original.modified;
	book.model = {
		...book.model,
		...copy(original.model),
		worksheets: [],
		sheets: [],
	};
	book.calcProperties = { fullCalcOnLoad: true };
	for (const id of snapshot.sheetOrder) {
		const data = snapshot.sheets[id];
		if (!data) throw Error("The worksheet is no longer available.");
		const previous = original.getWorksheet(Number(data.custom?.excelId));
		const sheet = book.addWorksheet(data.name, {
			properties: copy(previous?.properties),
			pageSetup: copy(previous?.pageSetup),
			headerFooter: copy(previous?.headerFooter),
			views: copy(previous?.views),
			state: data.hidden ? "hidden" : "visible",
		});
		const style = (value: ICellData["s"]) =>
			(typeof value === "string" ? snapshot.styles[value] : value) || undefined;
		for (const [r, info] of Object.entries(data.rowData || {})) {
			if (!info) continue;
			const row = sheet.getRow(+r + 1),
				old = info.custom?.excelRow;
			row.height =
				info.h != null
					? old?.height && Math.abs((old.height * 4) / 3 - info.h) < 0.001
						? old.height
						: (info.h * 3) / 4
					: undefined;
			row.hidden = !!info.hd;
			Object.assign(row, exportStyle(style(info.s), old?.style));
			row.outlineLevel = old?.outlineLevel || 0;
		}
		for (const [c, info] of Object.entries(data.columnData || {})) {
			if (!info) continue;
			const col = sheet.getColumn(+c + 1),
				old = info.custom?.excelColumn;
			col.width =
				info.w != null
					? old?.width && Math.abs(old.width * 7 + 5 - info.w) < 0.001
						? old.width
						: Math.max(0, (info.w - 5) / 7)
					: undefined;
			col.hidden = !!info.hd;
			col.style = exportStyle(style(info.s), old?.style);
			col.outlineLevel = old?.outlineLevel || 0;
		}
		for (const [r, row] of Object.entries(data.cellData || {}))
			for (const [c, cell] of Object.entries(
				(row || {}) as Record<number, ICellData>,
			)) {
				if (!cell) continue;
				const target = sheet.getCell(+r + 1, +c + 1);
				if (cell.p?.body?.textRuns?.length)
					throw Error("Rich-text cell export is not supported.");
				const v =
					cell.p?.body?.dataStream?.replace(/\r\n$/, "") ?? cell.v ?? null;
				if (cell.f)
					target.value = {
						formula: cell.f.replace(/^=/, ""),
						result:
							typeof v === "boolean" ||
							typeof v === "string" ||
							typeof v === "number"
								? v
								: undefined,
					};
				else if (cell.custom?.excelError && v === cell.custom.excelError.error)
					target.value = cell.custom.excelError;
				else target.value = v as ExcelJS.CellValue;
				target.style = exportStyle(style(cell.s), cell.custom?.excelStyle);
				if (cell.custom?.excelNote) target.note = copy(cell.custom.excelNote);
			}
		for (const range of data.mergeData || [])
			sheet.mergeCells(
				range.startRow + 1,
				range.startColumn + 1,
				range.endRow + 1,
				range.endColumn + 1,
			);
	}
	const buffer = await book.xlsx.writeBuffer();
	return new Uint8Array(buffer).buffer;
}
