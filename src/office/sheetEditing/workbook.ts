import type { WorkspaceHost } from "../../host/types";
import { openArchive, parseXml, serializeXml } from "../archive";
import { first, xmlPart } from "../ooxml";
import type { WorkbookDimensions } from "../sheetDimensions";
import {
	buildWorkbook as buildBase,
	type CellEdits,
	readWorkbook as readBase,
} from "../sheets";
import JSZip from "jszip";
import type * as XLSX from "xlsx";
import readBaseline, { baselineStyle, baselines } from "./baseline";
import type { SheetDefinition } from "./sheetCollection";
import type { WorkbookFormatting } from "./types";
import writeSheetCollection from "./writeSheetCollection";
import createStyleWriter from "./writeStyle";
import writeWorksheetStyles from "./writeWorksheet";

export type { CellEdits } from "../sheets";
export { cellInput, cellValue, isMergedChild, sheetRange } from "../sheets";
export { baselineStyle };

export async function readWorkbook(bytes: ArrayBuffer, name: string) {
	const workbook = await readBase(bytes, name);
	if (/\.xlsx$/i.test(name))
		await readBaseline(await openArchive(bytes), workbook);
	return workbook;
}

export async function buildWorkbook(
	original: XLSX.WorkBook,
	edits: CellEdits,
	name: string,
	dimensions: WorkbookDimensions,
	formatting: WorkbookFormatting = {},
	sheets?: SheetDefinition[],
) {
	const additions =
		sheets?.filter((sheet) => !original.SheetNames.includes(sheet.id)) ?? [];
	const book = additions.length
		? {
				...original,
				SheetNames: [
					...original.SheetNames,
					...additions.map((sheet) => sheet.id),
				],
				Sheets: {
					...original.Sheets,
					...Object.fromEntries(
						additions.map((sheet) => [sheet.id, { "!ref": "A1" }]),
					),
				},
			}
		: original;
	const bytes = await buildBase(book, edits, name, dimensions);
	if (!/\.xlsx$/i.test(name)) return bytes;
	const zip = await JSZip.loadAsync(bytes),
		baseline = baselines.get(original);
	const styles = baseline?.styles
		? parseXml(serializeXml(baseline.styles))
		: await xmlPart(zip, "xl/styles.xml");
	if (!styles) throw Error("The workbook stylesheet could not be preserved.");
	const writeStyle = createStyleWriter(styles);
	for (const [index, name] of book.SheetNames.entries()) {
		const path = `xl/worksheets/sheet${index + 1}.xml`,
			xml = await xmlPart(zip, path);
		if (!xml) throw Error("A worksheet could not be preserved.");
		writeWorksheetStyles(
			xml,
			baseline?.sheets[name],
			formatting[name],
			writeStyle,
		);
		const protection = baseline?.sheets[name]?.protection;
		if (protection) {
			const retained = xml.importNode(protection, true);
			const previous = first(xml, "sheetProtection");
			if (previous) previous.replaceWith(retained);
			else first(xml, "sheetData")?.after(retained);
		}
		zip.file(path, serializeXml(xml));
	}
	zip.file("xl/styles.xml", serializeXml(styles));
	if (baseline?.theme)
		zip.file("xl/theme/theme1.xml", serializeXml(baseline.theme));
	if (baseline?.workbookProtection) {
		const xml = await xmlPart(zip, "xl/workbook.xml");
		if (!xml) throw Error("The workbook protection could not be preserved.");
		const retained = xml.importNode(baseline.workbookProtection, true);
		const previous = first(xml, "workbookProtection");
		if (previous) previous.replaceWith(retained);
		else if (first(xml, "workbookPr"))
			first(xml, "workbookPr")?.after(retained);
		else xml.documentElement.prepend(retained);
		zip.file("xl/workbook.xml", serializeXml(xml));
	}
	if (sheets) await writeSheetCollection(zip, sheets, book.SheetNames);
	return zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
}

export function spreadsheetSaveName(
	name: string,
	formatting: WorkbookFormatting = {},
	sheets?: SheetDefinition[],
) {
	return (Object.keys(formatting).length || sheets) && !/\.xlsx$/i.test(name)
		? `${name.replace(/\.[^.]+$/, "")}.xlsx`
		: name;
}

export function saveSpreadsheet(
	host: WorkspaceHost,
	serialize: (name: string) => Promise<ArrayBuffer>,
	saveAs: boolean,
	name: string,
) {
	// Only formatting or worksheet changes need a different format; .xlsx holds both.
	return host.save(serialize, saveAs, /\.xlsx$/i.test(name) ? name : undefined);
}
