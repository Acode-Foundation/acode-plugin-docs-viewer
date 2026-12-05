import { openArchive, parseXml } from "../office/archive";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
/** Limit the first direct editor to document features covered by round-trip tests. */
export async function wordReadOnlyReason(
	bytes: ArrayBuffer,
): Promise<string | undefined> {
	const archive = await openArchive(bytes);
	for (const [name, part] of Object.entries(archive.files)) {
		if (part.dir) continue;
		if (
			/vbaProject|embeddings\/|activeX\/|_xmlsignatures\/|word\/charts\/|word\/diagrams\/|word\/comments\w+\.xml/i.test(
				name,
			)
		)
			return "This document contains comments, embedded or advanced content that the direct editor cannot safely preserve yet.";
		// Some writers always include an empty comments part.
		if (
			name === "word/comments.xml" &&
			parseXml(await part.async("string")).documentElement.children.length
		)
			return "Documents containing comments currently open read-only.";
		if (
			/\.rels$/i.test(name) &&
			[
				...parseXml(await part.async("string")).getElementsByTagNameNS(
					"*",
					"Relationship",
				),
			].some((rel) => rel.getAttribute("TargetMode") === "External")
		)
			return "Documents with external relationships currently open read-only.";
	}
	const main = archive.file("word/document.xml");
	if (!main) throw Error("This file is not a DOCX document.");
	const settings = archive.file("word/settings.xml");
	if (
		settings &&
		parseXml(await settings.async("string")).getElementsByTagNameNS(
			WORD,
			"documentProtection",
		).length
	)
		return "This document is protected.";
	const xml = parseXml(await main.async("string"));
	const reason = supportedContentReason(xml);
	if (reason) return reason;
	const references = [...xml.getElementsByTagNameNS(WORD, "headerReference")];
	if (!references.length) return;
	const rels = archive.file("word/_rels/document.xml.rels");
	const relationships = rels
		? [
				...parseXml(await rels.async("string")).getElementsByTagNameNS(
					"*",
					"Relationship",
				),
			]
		: [];
	for (const reference of references) {
		const id = reference.getAttributeNS(
			"http://schemas.openxmlformats.org/officeDocument/2006/relationships",
			"id",
		);
		const rel = relationships.find(
			(entry) =>
				entry.getAttribute("Id") === id &&
				entry.getAttribute("Type")?.endsWith("/header"),
		);
		const target = rel?.getAttribute("Target");
		const path = target
			? new URL(target, "https://document.invalid/word/document.xml")
			: undefined;
		const part =
			path?.origin === "https://document.invalid" &&
			archive.file(decodeURIComponent(path.pathname.slice(1)));
		if (!part) return "This document has an unresolved header part.";
		const header = parseXml(await part.async("string"));
		if (
			header.documentElement.localName !== "hdr" ||
			header.documentElement.namespaceURI !== WORD
		)
			return "This document has an unsupported header part.";
		const reason = supportedContentReason(header);
		if (reason) return reason;
	}
}

function supportedContentReason(xml: Document): string | undefined {
	for (const name of [
		"sdt",
		"fldChar",
		"fldSimple",
		"altChunk",
		"object",
		"pict",
		"txbxContent",
		"ins",
		"del",
		"moveFrom",
		"moveTo",
		"footerReference",
		"footnoteReference",
		"endnoteReference",
		"commentReference",
		"commentRangeStart",
		"customXml",
		"subDoc",
		"trackChanges",
		"pPrChange",
		"rPrChange",
		"sectPrChange",
	])
		if (xml.getElementsByTagNameNS(WORD, name).length)
			return "This document uses content that the direct editor cannot safely preserve yet.";
	if (
		xml.getElementsByTagNameNS(
			"http://schemas.openxmlformats.org/officeDocument/2006/math",
			"oMath",
		).length ||
		xml.getElementsByTagNameNS(
			"http://schemas.openxmlformats.org/markup-compatibility/2006",
			"AlternateContent",
		).length ||
		xml.getElementsByTagNameNS(WORD, "sectPr").length > 1 ||
		[...xml.getElementsByTagNameNS(WORD, "cols")].some(
			(el) => Number(el.getAttributeNS(WORD, "num") || 1) > 1,
		)
	)
		return "Equations, alternate content and complex sections currently open read-only.";
	for (const properties of xml.getElementsByTagNameNS(WORD, "rPr")) {
		const normal = properties
			.getElementsByTagNameNS(WORD, "sz")[0]
			?.getAttributeNS(WORD, "val");
		const complex = properties
			.getElementsByTagNameNS(WORD, "szCs")[0]
			?.getAttributeNS(WORD, "val");
		if (normal && complex && normal !== complex)
			return "Different text and complex-script font sizes are not safely preserved by this editor yet.";
	}
}
