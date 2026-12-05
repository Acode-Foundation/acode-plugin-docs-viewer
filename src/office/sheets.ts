import * as XLSX from "xlsx";
import JSZip from "jszip";
import { openArchive, parseXml, serializeXml } from "./archive";
import { descendants, relationships, xmlPart, NS } from "./ooxml";
import {
	persistentDimensions,
	type WorkbookDimensions,
} from "./sheetDimensions";
export interface CellEdit {
	input?: string;
	note?: string;
}
export type CellEdits = Record<string, Record<string, CellEdit>>;
// SheetJS CE does not read XLSX sheetProtection or round-trip its password hashes.
const protections = new WeakMap<XLSX.WorkBook, Map<string, string>>();
export async function readWorkbook(bytes: ArrayBuffer, name = "workbook.xlsx") {
	const archive =
		new Uint8Array(bytes)[0] === 0x50 && new Uint8Array(bytes)[1] === 0x4b
			? await openArchive(bytes)
			: undefined;
	const workbook = XLSX.read(bytes, {
		type: "array",
		raw: /\.(csv|tsv)$/i.test(name),
		FS: /\.tsv$/i.test(name) ? "\t" : undefined,
		cellFormula: true,
		cellDates: true,
		cellStyles: true,
		cellNF: true,
	});
	if (!workbook.SheetNames.length)
		throw Error("This workbook has no worksheets.");
	if (workbook.SheetNames.length > 256)
		throw Error("This workbook has too many worksheets for this device.");
	if (archive?.file("xl/workbook.xml")) {
		const xml = await xmlPart(archive, "xl/workbook.xml");
		const rels = await relationships(archive, "xl/workbook.xml");
		const retained = new Map<string, string>();
		for (const entry of descendants(xml!, "sheet")) {
			const sheetName = entry.getAttribute("name") || "";
			const sheet = workbook.Sheets[sheetName];
			const ref = rels.get(entry.getAttributeNS(NS.r, "id") || "");
			if (!sheet || !ref || ref.external) continue;
			const source = await archive.file(ref.path)?.async("string");
			if (!source?.includes("sheetProtection")) continue;
			const protection = descendants(parseXml(source), "sheetProtection")[0];
			if (!protection) continue;
			retained.set(
				sheetName,
				new XMLSerializer().serializeToString(protection),
			);
			if (!["0", "false"].includes(protection.getAttribute("sheet") || ""))
				sheet["!protect"] = {};
		}
		protections.set(workbook, retained);
	}
	return workbook;
}
export function cellInput(cell: XLSX.CellObject | undefined) {
	if (cell?.f) return "=" + cell.f;
	if (cell?.v instanceof Date) return cell.v.toISOString().slice(0, 10);
	return cell?.v === undefined ? "" : String(cell.v);
}
export function cellValue(input: string): XLSX.CellObject {
	if (input.startsWith("=")) {
		if (input.length === 1)
			throw Error("Enter a formula after the equals sign.");
		return { t: "n", f: input.slice(1) };
	}
	if (input === "") return { t: "z" };
	if (/^(true|false)$/i.test(input))
		return { t: "b", v: input.toLowerCase() === "true" };
	if (
		/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(input) &&
		Number.isFinite(Number(input))
	)
		return { t: "n", v: Number(input) };
	return { t: "s", v: input };
}
export async function buildWorkbook(
	original: XLSX.WorkBook,
	edits: CellEdits,
	name = "workbook.xlsx",
	dimensions: WorkbookDimensions = {},
) {
	const ext = name.split(".").pop()?.toLowerCase();
	const writers: Record<string, XLSX.BookType> = {
		xlsx: "xlsx",
		xls: "biff8",
		ods: "ods",
		csv: "csv",
		tsv: "csv",
	};
	const bookType = writers[ext || ""];
	if (!bookType) throw Error("Unsupported spreadsheet filename.");
	const textFormat = ext === "csv" || ext === "tsv";
	const workbook = { ...original, Sheets: { ...original.Sheets } };
	const sizes = persistentDimensions(dimensions, name, {
		sheets: original.Sheets,
	});
	for (const [name, changes] of Object.entries(edits)) {
		const sheet = { ...original.Sheets[name] };
		workbook.Sheets[name] = sheet;
		for (const [address, edit] of Object.entries(changes)) {
			const previous = sheet[address] as XLSX.CellObject | undefined;
			const cell = { ...previous };
			if (edit.input !== undefined) {
				delete cell.f;
				delete cell.F;
				delete cell.w;
				delete cell.v;
				delete cell.h;
				delete cell.r;
				Object.assign(
					cell,
					textFormat ? { t: "s", v: edit.input } : cellValue(edit.input),
				);
			}
			if (edit.note !== undefined)
				cell.c = edit.note
					? [{ a: "Docs Workspace", t: edit.note }]
					: undefined;
			if (bookType === "ods" && cell.c?.length && cell.t === "z")
				Object.assign(cell, { t: "s", v: "" });
			sheet[address] = cell;
			const position = XLSX.utils.decode_cell(address);
			const range = XLSX.utils.decode_range(sheet["!ref"] || "A1");
			range.e.r = Math.max(range.e.r, position.r);
			range.e.c = Math.max(range.e.c, position.c);
			range.s.r = Math.min(range.s.r, position.r);
			range.s.c = Math.min(range.s.c, position.c);
			sheet["!ref"] = XLSX.utils.encode_range(range);
		}
	}
	// Cached formula results may now be stale. Ask spreadsheet applications to recalculate.
	for (const name of workbook.SheetNames) {
		const sheet = { ...workbook.Sheets[name] };
		workbook.Sheets[name] = sheet;
		// Writers may normalize metadata in place. Never mutate the loaded baseline.
		if (sheet["!cols"])
			sheet["!cols"] = sheet["!cols"].map((col) => ({ ...col }));
		if (sheet["!rows"])
			sheet["!rows"] = sheet["!rows"].map((row) => ({ ...row }));
		for (const [index, width] of Object.entries(sizes[name]?.columns || {})) {
			const columns = (sheet["!cols"] ||= []);
			const column = (columns[Number(index)] = {
				...columns[Number(index)],
				wpx: width,
			});
			delete column.width;
			delete column.wch;
		}
		for (const [index, height] of Object.entries(sizes[name]?.rows || {})) {
			const rows = (sheet["!rows"] ||= []);
			const row = (rows[Number(index)] = {
				...rows[Number(index)],
				hpt: (height * 3) / 4,
			});
			delete row.hpx;
		}
		for (const address of Object.keys(sheet)) {
			const cell = sheet[address];
			if (!address.startsWith("!") && cell?.f) {
				if (bookType === "biff8")
					throw Error(
						"The offline XLS writer cannot preserve formulas. Your edits are still open; use an XLSX or ODS document to edit formulas.",
					);
				sheet[address] = { ...cell };
				delete sheet[address].v;
				delete sheet[address].w;
				// ODS treats an undefined numeric cache as #NUM! and replaces the formula.
				// An empty string cache keeps the formula intact without inventing a result.
				if (bookType === "ods")
					Object.assign(sheet[address], { t: "s", v: "" });
			}
		}
	}
	const bytes = XLSX.write(workbook, {
		bookType,
		FS: ext === "tsv" ? "\t" : undefined,
		type: "array",
		cellStyles: true,
		compression: true,
	}) as ArrayBuffer;
	if (bookType !== "xlsx") return bytes;
	// SheetJS CE does not serialize Workbook.CalcPr. Set it in the generated OOXML.
	const archive = await JSZip.loadAsync(bytes);
	for (const [sheetName, protection] of protections.get(original) || []) {
		const index = workbook.SheetNames.indexOf(sheetName);
		const part = `xl/worksheets/sheet${index + 1}.xml`;
		const xml = await xmlPart(archive, part);
		if (!xml) throw Error("A protected worksheet could not be preserved.");
		const previous = descendants(xml, "sheetProtection")[0];
		const retained = xml.importNode(parseXml(protection).documentElement, true);
		if (previous) previous.replaceWith(retained);
		else descendants(xml, "sheetData")[0].after(retained);
		archive.file(part, serializeXml(xml));
	}
	// SheetJS emits trailing size-only rows, but skips those preceding !ref.
	// Keep their formatting without creating cells or expanding the used range.
	for (const [index, name] of workbook.SheetNames.entries()) {
		const sheet = workbook.Sheets[name];
		const first = XLSX.utils.decode_range(sheet["!ref"] || "A1").s.r;
		const before = Object.keys(sizes[name]?.rows || {})
			.map(Number)
			.filter((row) => row < first)
			.sort((a, b) => a - b);
		if (!before.length) continue;
		const part = `xl/worksheets/sheet${index + 1}.xml`;
		const xml = await archive.file(part)!.async("string");
		const rows = before
			.map((index) => {
				const row = sheet["!rows"]![index];
				return `<row r="${index + 1}" ht="${row.hpt}" customHeight="1"${row.hidden ? ' hidden="1"' : ""}${row.level ? ` outlineLevel="${row.level}"` : ""}/>`;
			})
			.join("");
		archive.file(part, xml.replace("<sheetData>", `<sheetData>${rows}`));
	}
	const xml = await archive.file("xl/workbook.xml")!.async("string");
	archive.file(
		"xl/workbook.xml",
		xml
			.replace(/<calcPr\b[^>]*\/>/g, "")
			.replace(
				"</workbook>",
				'<calcPr calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/></workbook>',
			),
	);
	return archive.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
}
export function sheetRange(sheet: XLSX.WorkSheet) {
	const range = XLSX.utils.decode_range(sheet["!ref"] || "A1");
	return {
		rows: Math.min(1048576, Math.max(20, range.e.r + 1)),
		columns: Math.min(16384, Math.max(8, range.e.c + 1)),
	};
}
export function isMergedChild(sheet: XLSX.WorkSheet, address: string) {
	const cell = XLSX.utils.decode_cell(address);
	return (sheet["!merges"] || []).some(
		(range) =>
			cell.r >= range.s.r &&
			cell.r <= range.e.r &&
			cell.c >= range.s.c &&
			cell.c <= range.e.c &&
			(cell.r !== range.s.r || cell.c !== range.s.c),
	);
}
