import { parseXml } from "../archive";
import { descendants, first, NS, relationships, xmlPart } from "../ooxml";
import type JSZip from "jszip";
import type * as XLSX from "xlsx";
import readStyle, { themeColors } from "./styleXml";
import type { CellStyle } from "./types";

export interface SheetBaseline {
	protection?: Element;
	cells: Record<string, number>;
	rows: Record<string, number>;
	columns: Array<{ min: number; max: number; style: number }>;
}
export interface WorkbookBaseline {
	styles?: Document;
	workbookProtection?: Element;
	theme?: Document;
	sheets: Record<string, SheetBaseline>;
	cache: Map<number, CellStyle>;
}
export const baselines = new WeakMap<XLSX.WorkBook, WorkbookBaseline>();

export default async function readBaseline(
	zip: JSZip,
	workbook: XLSX.WorkBook,
) {
	const styles = await xmlPart(zip, "xl/styles.xml");
	const source = await xmlPart(zip, "xl/workbook.xml"),
		rels = await relationships(zip, "xl/workbook.xml");
	const baseline: WorkbookBaseline = {
		styles,
		workbookProtection: source
			? first(source, "workbookProtection")
			: undefined,
		theme: await xmlPart(zip, "xl/theme/theme1.xml"),
		sheets: {},
		cache: new Map(),
	};
	for (const node of source ? descendants(source, "sheet") : []) {
		const name = node.getAttribute("name") || "",
			reference = rels.get(node.getAttributeNS(NS.r, "id") || "");
		if (!reference || reference.external) continue;
		const text = await zip.file(reference.path)?.async("string");
		if (text) baseline.sheets[name] = readSheetBaseline(text);
	}
	baselines.set(workbook, baseline);
}

export function baseStyleId(
	baseline: SheetBaseline | undefined,
	address: string,
	row: number,
	column: number,
) {
	return (
		baseline?.cells[address] ??
		baseline?.rows[row] ??
		baseline?.columns.find(
			(range) => column >= range.min && column <= range.max,
		)?.style ??
		0
	);
}
export function baselineStyle(
	workbook: XLSX.WorkBook | undefined,
	sheet: string,
	address: string,
	row: number,
	column: number,
) {
	const baseline = workbook && baselines.get(workbook);
	if (!baseline?.styles) return {};
	const id = baseStyleId(baseline.sheets[sheet], address, row, column);
	let style = baseline.cache.get(id);
	if (!style) {
		style = readStyle(baseline.styles, id, themeColors(baseline.theme));
		baseline.cache.set(id, style);
	}
	return style;
}

const spreadsheetNamespace =
	"http://schemas.openxmlformats.org/spreadsheetml/2006/main";

// Worksheets can hold hundreds of thousands of cells; scan start tags instead of building a second DOM.
function readSheetBaseline(xml: string): SheetBaseline {
	const cells: Record<string, number> = {},
		rows: Record<string, number> = {};
	const columns: SheetBaseline["columns"] = [];
	for (const [, tag, attributes] of xml.matchAll(
		/<(?:[\w.-]+:)?(c|row|col)(?=[\s/>])([^>]*)>/g,
	)) {
		const style = attribute(attributes, tag === "col" ? "style" : "s");
		if (style === undefined) continue;
		if (tag === "c") {
			const address = attribute(attributes, "r");
			if (address) cells[address] = Number(style);
		} else if (tag === "row") {
			const index = attribute(attributes, "r");
			if (index) rows[String(Number(index) - 1)] = Number(style);
		} else
			columns.push({
				min: Number(attribute(attributes, "min")) - 1,
				max: Number(attribute(attributes, "max")) - 1,
				style: Number(style),
			});
	}
	const protection = xml.match(
		/<((?:[\w.-]+:)?)sheetProtection(?=[\s/>])[^>]*?\/?>/,
	);
	return {
		protection: protection
			? first(
					parseXml(
						protection[0]
							.replace(/\/?>$/, "/>")
							.replace(
								/^<([\w.-]+:)?sheetProtection/,
								`<$1sheetProtection xmlns${protection[1] ? ":" + protection[1].slice(0, -1) : ""}="${spreadsheetNamespace}"`,
							),
					),
					"sheetProtection",
				)
			: undefined,
		cells,
		rows,
		columns,
	};
}

const attributePatterns = new Map<string, RegExp>();
function attribute(attributes: string, name: string) {
	let pattern = attributePatterns.get(name);
	if (!pattern) {
		pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`);
		attributePatterns.set(name, pattern);
	}
	return attributes.match(pattern)?.[1];
}
