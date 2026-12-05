import { children, descendants, first } from "../ooxml";
import * as XLSX from "xlsx";
import { baseStyleId, type SheetBaseline } from "./baseline";
import resolveCellStyle from "./formatting";
import type { CellStyle, SheetFormatting } from "./types";

export default function writeWorksheetStyles(
	xml: Document,
	baseline: SheetBaseline | undefined,
	formatting: SheetFormatting | undefined,
	writeStyle: (base: number, patch: CellStyle) => number,
) {
	const data = sheetData(xml);
	const rows = new Map(
		children(data, "row").map((row) => [
			Number(row.getAttribute("r")) - 1,
			row,
		]),
	);
	const cells = new Map(
		descendants(data, "c").map((cell) => [
			cell.getAttribute("r") || "A1",
			cell,
		]),
	);
	const rowIndexes = new Set(
		[
			...Object.keys(baseline?.rows || {}),
			...Object.keys(formatting?.rows || {}),
		].map(Number),
	);
	for (const index of rowIndexes) {
		const row = ensureRow(index);
		row.setAttribute(
			"s",
			String(
				writeStyle(
					baseline?.rows[index] ?? 0,
					formatting?.rows[index]?.style ?? {},
				),
			),
		);
		row.setAttribute("customFormat", "1");
	}
	writeColumns(xml, baseline, formatting, writeStyle);
	for (const address of Object.keys(baseline?.cells || {})) ensureCell(address);
	for (const key of Object.keys(formatting?.cells || {})) {
		const [r, c] = key.split(":").map(Number);
		ensureCell(XLSX.utils.encode_cell({ r, c }));
	}
	const formattedRows = Object.keys(formatting?.rows || {}).map(Number),
		formattedColumns = Object.keys(formatting?.columns || {}).map(Number);
	const crossings = new Set<string>();
	for (const r of new Set([
		...formattedRows,
		...Object.keys(baseline?.rows || {}).map(Number),
	])) {
		for (const c of formattedColumns) crossing(r, c);
	}
	for (const r of formattedRows) {
		for (const range of baseline?.columns || []) {
			for (let c = range.min; c <= range.max; c += 1) crossing(r, c);
		}
	}
	for (const address of crossings) ensureCell(address);

	for (const [address, cell] of cells) {
		const { r, c } = XLSX.utils.decode_cell(address);
		const base = baseline
			? baseStyleId(baseline, address, r, c)
			: Number(cell.getAttribute("s") || 0);
		cell.setAttribute(
			"s",
			String(writeStyle(base, resolveCellStyle({}, formatting, r, c))),
		);
	}

	const dimension = first(xml, "dimension");
	if (dimension) {
		const bounds = XLSX.utils.decode_range(
			dimension.getAttribute("ref") || "A1",
		);
		for (const address of cells.keys()) {
			const { r, c } = XLSX.utils.decode_cell(address);
			bounds.s.r = Math.min(bounds.s.r, r);
			bounds.s.c = Math.min(bounds.s.c, c);
			bounds.e.r = Math.max(bounds.e.r, r);
			bounds.e.c = Math.max(bounds.e.c, c);
		}
		dimension.setAttribute("ref", XLSX.utils.encode_range(bounds));
	}

	function crossing(row: number, column: number) {
		crossings.add(XLSX.utils.encode_cell({ r: row, c: column }));
		if (crossings.size > 50000)
			throw Error(
				"This workbook has too many individual row and column formatting intersections to export on this device.",
			);
	}

	function ensureRow(index: number) {
		let row = rows.get(index);
		if (row) return row;
		row = xml.createElementNS(data.namespaceURI, "row");
		row.setAttribute("r", String(index + 1));
		const after = children(data, "row").find(
			(item) => Number(item.getAttribute("r")) > index + 1,
		);
		data.insertBefore(row, after ?? null);
		rows.set(index, row);
		return row;
	}
	function ensureCell(address: string) {
		let cell = cells.get(address);
		if (cell) return cell;
		const { r, c } = XLSX.utils.decode_cell(address),
			row = ensureRow(r);
		cell = xml.createElementNS(data.namespaceURI, "c");
		cell.setAttribute("r", address);
		const after = children(row, "c").find(
			(item) => XLSX.utils.decode_cell(item.getAttribute("r") || "A1").c > c,
		);
		row.insertBefore(cell, after ?? null);
		cells.set(address, cell);
		return cell;
	}
}

function writeColumns(
	xml: Document,
	baseline: SheetBaseline | undefined,
	formatting: SheetFormatting | undefined,
	writeStyle: (base: number, patch: CellStyle) => number,
) {
	const previous = children(first(xml, "cols"), "col");
	const points = new Set<number>();
	for (const node of previous) {
		points.add(Number(node.getAttribute("min")));
		points.add(Number(node.getAttribute("max")) + 1);
	}
	for (const range of baseline?.columns || []) {
		points.add(range.min + 1);
		points.add(range.max + 2);
	}
	for (const column of Object.keys(formatting?.columns || {}).map(Number)) {
		points.add(column + 1);
		points.add(column + 2);
	}
	if (!points.size) return;
	const columns =
		first(xml, "cols") ??
		xml.createElementNS(xml.documentElement.namespaceURI, "cols");
	columns.replaceChildren();
	const sorted = [...points].sort((a, b) => a - b);
	for (let index = 0; index < sorted.length - 1; index++) {
		const min = sorted[index],
			max = sorted[index + 1] - 1;
		const source = previous.find(
			(node) =>
				Number(node.getAttribute("min")) <= min &&
				Number(node.getAttribute("max")) >= min,
		);
		const base = baseline?.columns.find(
			(range) => min - 1 >= range.min && min - 1 <= range.max,
		)?.style;
		const patch = formatting?.columns[min - 1]?.style;
		if (!source && base === undefined && !patch) continue;
		const node =
			(source?.cloneNode(true) as Element) ??
			xml.createElementNS(columns.namespaceURI, "col");
		node.setAttribute("min", String(min));
		node.setAttribute("max", String(max));
		node.setAttribute(
			"style",
			String(
				writeStyle(
					base ?? Number(source?.getAttribute("style") || 0),
					patch ?? {},
				),
			),
		);
		columns.append(node);
	}
	if (!columns.parentNode) first(xml, "sheetData")?.before(columns);
}

function sheetData(xml: Document) {
	const data = first(xml, "sheetData");
	if (!data) throw Error("The worksheet has no cell data.");
	return data;
}
