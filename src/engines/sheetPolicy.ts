import { openArchive } from "../office/archive";
import { xmlPart, descendants } from "../office/ooxml";
/** Deny features whose representation cannot yet round-trip through the local editor. */
export async function sheetReadOnlyReason(bytes: ArrayBuffer) {
	const zip = await openArchive(bytes);
	const forbidden =
		/^xl\/(?:charts|drawings|pivot|slicer|tables|externalLinks|vbaProject|connections|queryTables|threadedComments|person)|^customXml\/|^_xmlsignatures\//i;
	if (
		Object.keys(zip.files).some(
			(name) =>
				!zip.files[name].dir &&
				forbidden.test(name) &&
				!/^xl\/drawings\/vmlDrawing\d+\.vml$/.test(name),
		)
	)
		return "This workbook contains charts, drawings, tables or other structures that must be preserved in a read-only view.";
	for (const name of Object.keys(zip.files).filter((name) =>
		/^xl\/drawings\/vmlDrawing\d+\.vml$/.test(name),
	)) {
		const xml = await xmlPart(zip, name);
		if (
			!xml ||
			!descendants(xml, "ClientData").length ||
			descendants(xml, "shape").some(
				(node) =>
					descendants(node, "ClientData").length !== 1 ||
					descendants(node, "ClientData")[0].getAttribute("ObjectType") !==
						"Note",
			)
		)
			return "Unsupported worksheet drawing.";
	}
	for (const name of Object.keys(zip.files).filter((name) =>
		/^xl\/(?:workbook|worksheets\/sheet\d+)\.xml$/.test(name),
	)) {
		const xml = await xmlPart(zip, name);
		if (!xml) return "The workbook package is incomplete.";
		for (const tag of [
			"sheetProtection",
			"workbookProtection",
			"conditionalFormatting",
			"dataValidations",
			"extLst",
			"definedNames",
			"autoFilter",
			"oleObjects",
			"controls",
			"sheetPr",
		]) {
			// Basic sheet properties are retained by ExcelJS; code names and advanced page modes are not.
			const nodes = descendants(xml, tag);
			if (tag === "sheetPr") {
				if (nodes.some((node) => node.hasAttribute("codeName")))
					return "Workbook scripts are not supported.";
				continue;
			}
			if (nodes.length)
				return "This workbook contains protected or unsupported structures and is read-only.";
		}
		if (
			descendants(xml, "f").some((node) =>
				["array", "dataTable"].includes(node.getAttribute("t") || ""),
			)
		)
			return "Array and data-table formulas are read-only.";
	}
	const strings = await xmlPart(zip, "xl/sharedStrings.xml");
	if (strings && descendants(strings, "r").length)
		return "Rich-text cells are read-only in this editor.";
	return undefined;
}
