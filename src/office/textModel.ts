import { addWordComment } from "./comments";
import { archiveBytes, openArchive, parseXml, serializeXml } from "./archive";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const DRAW = "http://schemas.openxmlformats.org/drawingml/2006/main";
export interface TextRun {
	id: string;
	part: string;
	index: number;
	text: string;
	section: string;
	bold: boolean;
	italic: boolean;
	color: string;
	fontSize: string;
}
export interface RunEdit {
	comment?: string;
	text: string;
	bold: boolean;
	italic: boolean;
	color: string;
	fontSize: string;
}
export interface OfficeTextModel {
	sourceBytes: ArrayBuffer;
	runs: TextRun[];
	kind: "word" | "slides";
	readOnlyReason?: string;
}
export async function readTextModel(
	bytes: ArrayBuffer,
	kind: OfficeTextModel["kind"],
): Promise<OfficeTextModel> {
	const zip = await openArchive(bytes);
	const runs: TextRun[] = [];
	let reason = "";
	if (Object.keys(zip.files).some((name) => name.startsWith("_xmlsignatures/")))
		reason =
			"This document is digitally signed. Editing is disabled to preserve its signatures.";
	const parts = Object.keys(zip.files)
		.filter((name) =>
			kind === "word"
				? /^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(
						name,
					)
				: /^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/.test(
						name,
					),
		)
		.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
	if (!parts.length) throw Error("This is not a supported Office document.");
	if (kind === "word" && zip.file("word/settings.xml")) {
		const settings = parseXml(
			await zip.file("word/settings.xml")!.async("string"),
		);
		const protection = settings.getElementsByTagNameNS(
			WORD,
			"documentProtection",
		)[0];
		if (
			protection &&
			["1", "true", "on"].includes(
				protection.getAttributeNS(WORD, "enforcement") || "",
			)
		)
			reason = "This Word document restricts editing. It is open read-only.";
	}
	for (const part of parts) {
		const xml = parseXml(await zip.file(part)!.async("string"));
		const ns = kind === "word" ? WORD : DRAW;
		const nodes = [...xml.getElementsByTagNameNS(ns, "t")];
		if (runs.length + nodes.length > 25000)
			throw Error(
				"This document has too many text segments to edit on this device.",
			);
		nodes.forEach((node, index) => {
			const properties = [...(node.parentElement?.children || [])].find(
				(child) => child.localName === "rPr",
			);
			const flag = (name: string) => {
				if (kind !== "word") return properties?.getAttribute(name) === "1";
				const property = properties?.getElementsByTagNameNS(ns, name)[0];
				return (
					!!property &&
					!["0", "false", "off"].includes(
						property.getAttributeNS(ns, "val") || "",
					)
				);
			};
			const size =
				kind === "word"
					? properties
							?.getElementsByTagNameNS(ns, "sz")[0]
							?.getAttributeNS(ns, "val")
					: properties?.getAttribute("sz");
			const color =
				kind === "word"
					? properties
							?.getElementsByTagNameNS(ns, "color")[0]
							?.getAttributeNS(ns, "val")
					: properties
							?.getElementsByTagNameNS(ns, "srgbClr")[0]
							?.getAttribute("val");
			runs.push({
				id: part + "#" + index,
				part,
				index,
				text: node.textContent || "",
				section: sectionLabel(part),
				bold: flag("b"),
				italic: flag("i"),
				color: /^[0-9a-f]{6}$/i.test(color || "") ? "#" + color : "#222222",
				fontSize: size
					? String(Number(size) / (kind === "word" ? 2 : 100))
					: "",
			});
		});
	}
	return {
		sourceBytes: bytes,
		runs,
		kind,
		readOnlyReason: reason || undefined,
	};
}
export async function applyTextEdits(
	model: OfficeTextModel,
	edits: Record<string, RunEdit>,
) {
	if (model.readOnlyReason && Object.keys(edits).length)
		throw Error(model.readOnlyReason);
	if (!Object.keys(edits).length) return model.sourceBytes;
	// Start from the original package without recompressing it just to clone it.
	const output = await openArchive(model.sourceBytes);
	const byPart = new Map<string, TextRun[]>();
	for (const run of model.runs)
		if (edits[run.id])
			byPart.set(run.part, [...(byPart.get(run.part) || []), run]);
	for (const [part, runs] of byPart) {
		const xml = parseXml(await output.file(part)!.async("string"));
		const ns = model.kind === "word" ? WORD : DRAW;
		const nodes = [...xml.getElementsByTagNameNS(ns, "t")];
		for (const run of runs) {
			const edit = edits[run.id];
			const node = nodes[run.index];
			if (!node || node.textContent !== run.text)
				throw Error("Document text changed unexpectedly. Reopen the document.");
			node.textContent = edit.text;
			node.setAttributeNS(
				"http://www.w3.org/XML/1998/namespace",
				"xml:space",
				"preserve",
			);
			const parent = node.parentElement;
			if (!parent) continue;
			if (
				edit.comment?.trim() &&
				model.kind === "word" &&
				part === "word/document.xml"
			)
				await addWordComment(output, xml, parent, edit.comment.trim());
			if (
				edit.bold === run.bold &&
				edit.italic === run.italic &&
				edit.color === run.color &&
				edit.fontSize === run.fontSize
			)
				continue;
			let properties = [...parent.children].find(
				(child) => child.localName === "rPr",
			);
			if (!properties) {
				properties = xml.createElementNS(
					ns,
					model.kind === "word" ? "w:rPr" : "a:rPr",
				);
				parent.insertBefore(properties, parent.firstChild);
			}
			for (const [key, value, original] of [
				["b", edit.bold, run.bold],
				["i", edit.italic, run.italic],
			] as const) {
				if (value === original) continue;
				if (model.kind === "word") {
					let child = properties.getElementsByTagNameNS(ns, key)[0];
					if (!child) {
						child = xml.createElementNS(ns, "w:" + key);
						properties.append(child);
					}
					child.setAttributeNS(ns, "w:val", value ? "1" : "0");
				} else properties.setAttribute(key, value ? "1" : "0");
			}
			if (edit.fontSize !== run.fontSize && edit.fontSize) {
				const size = Number(edit.fontSize);
				if (!Number.isFinite(size) || size < 1 || size > 400)
					throw Error("Font size must be between 1 and 400 points.");
				if (model.kind === "word") {
					let child = properties.getElementsByTagNameNS(ns, "sz")[0];
					if (!child) {
						child = xml.createElementNS(ns, "w:sz");
						properties.append(child);
					}
					child.setAttributeNS(ns, "w:val", String(Math.round(size * 2)));
				} else properties.setAttribute("sz", String(Math.round(size * 100)));
			}
			if (edit.color !== run.color) {
				if (!/^#[0-9a-f]{6}$/i.test(edit.color))
					throw Error("Invalid text color.");
				if (model.kind === "word") {
					let child = properties.getElementsByTagNameNS(ns, "color")[0];
					if (!child) {
						child = xml.createElementNS(ns, "w:color");
						properties.append(child);
					}
					child.setAttributeNS(ns, "w:val", edit.color.slice(1));
					for (const key of ["themeColor", "themeTint", "themeShade"])
						child.removeAttributeNS(ns, key);
				} else {
					for (const child of [...properties.children])
						if (
							["solidFill", "gradFill", "noFill", "pattFill"].includes(
								child.localName,
							)
						)
							child.remove();
					const fill = xml.createElementNS(ns, "a:solidFill");
					const color = xml.createElementNS(ns, "a:srgbClr");
					color.setAttribute("val", edit.color.slice(1));
					fill.append(color);
					properties.append(fill);
				}
			}
		}
		output.file(part, serializeXml(xml));
	}
	return archiveBytes(output);
}
function sectionLabel(part: string) {
	const n = part.match(/(\d+)\.xml$/)?.[1];
	if (part.includes("notesSlide")) return "Speaker notes " + n;
	if (part.includes("/slide")) return "Slide " + n;
	if (part.includes("header")) return "Header " + n;
	if (part.includes("footer")) return "Footer " + n;
	if (part.includes("footnotes")) return "Footnotes";
	if (part.includes("endnotes")) return "Endnotes";
	return "Document";
}
