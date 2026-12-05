import { parseXml, serializeXml } from "../archive";
import { descendants, first, xmlPart } from "../ooxml";
import type JSZip from "jszip";
import {
	rewriteSheetReferences,
	type SheetDefinition,
} from "./sheetCollection";

export default async function writeSheetCollection(
	zip: JSZip,
	sheets: SheetDefinition[],
	original: string[],
) {
	const workbook = await xmlPart(zip, "xl/workbook.xml");
	const container = workbook && first(workbook, "sheets");
	if (!workbook || !container)
		throw Error("The worksheet order could not be saved.");
	const entries = new Map(
		descendants(container, "sheet").map((entry) => [
			entry.getAttribute("name"),
			entry,
		]),
	);
	for (const sheet of sheets) {
		const entry = entries.get(sheet.id);
		if (!entry) throw Error("A worksheet could not be saved.");
		entry.setAttribute("name", sheet.name);
		container.append(entry);
	}
	for (const node of descendants(workbook, "definedName")) {
		if (node.hasAttribute("localSheetId")) {
			const id = original[Number(node.getAttribute("localSheetId"))];
			node.setAttribute(
				"localSheetId",
				String(sheets.findIndex((sheet) => sheet.id === id)),
			);
		}
	}
	for (const view of descendants(workbook, "workbookView")) {
		for (const key of ["activeTab", "firstSheet"]) {
			if (!view.hasAttribute(key)) continue;
			const id = original[Number(view.getAttribute(key))];
			view.setAttribute(
				key,
				String(
					Math.max(
						0,
						sheets.findIndex((sheet) => sheet.id === id),
					),
				),
			);
		}
	}
	zip.file("xl/workbook.xml", serializeXml(workbook));
	for (const part of zip.file(/^xl\/.*\.xml$/)) {
		if (
			!/(?:<f[\s>]|:f[\s>]|definedName|hyperlink)/.test(
				await part.async("string"),
			)
		)
			continue;
		const xml = parseXml(await part.async("string"));
		for (const node of Array.from(xml.getElementsByTagName("*"))) {
			if (node.localName === "f" || node.localName === "definedName")
				node.textContent = rewriteSheetReferences(
					node.textContent || "",
					sheets,
				);
			if (node.localName === "hyperlink" && node.hasAttribute("location"))
				node.setAttribute(
					"location",
					rewriteSheetReferences(node.getAttribute("location") || "", sheets),
				);
		}
		zip.file(part.name, serializeXml(xml));
	}
}
