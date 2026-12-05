import type JSZip from "jszip";
import { parseXml, serializeXml } from "./archive";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
export async function addWordComment(
	zip: JSZip,
	document: Document,
	run: Element,
	text: string,
) {
	const comments = zip.file("word/comments.xml")
		? parseXml(await zip.file("word/comments.xml")!.async("string"))
		: parseXml(`<w:comments xmlns:w="${WORD}"/>`);
	const ids = [...comments.getElementsByTagNameNS(WORD, "comment")]
		.map((node) => Number(node.getAttributeNS(WORD, "id")))
		.filter(Number.isFinite);
	const id = String(Math.max(-1, ...ids) + 1);
	const comment = comments.createElementNS(WORD, "w:comment");
	comment.setAttributeNS(WORD, "w:id", id);
	comment.setAttributeNS(WORD, "w:author", "Docs Workspace");
	comment.setAttributeNS(WORD, "w:initials", "DW");
	comment.setAttributeNS(WORD, "w:date", new Date().toISOString());
	const paragraph = comments.createElementNS(WORD, "w:p");
	const contentRun = comments.createElementNS(WORD, "w:r");
	const content = comments.createElementNS(WORD, "w:t");
	content.textContent = text;
	contentRun.append(content);
	paragraph.append(contentRun);
	comment.append(paragraph);
	comments.documentElement.append(comment);
	zip.file("word/comments.xml", serializeXml(comments));
	const parent = run.parentNode;
	if (!parent) throw Error("This text cannot receive a comment.");
	const start = document.createElementNS(WORD, "w:commentRangeStart");
	start.setAttributeNS(WORD, "w:id", id);
	parent.insertBefore(start, run);
	const end = document.createElementNS(WORD, "w:commentRangeEnd");
	end.setAttributeNS(WORD, "w:id", id);
	const referenceRun = document.createElementNS(WORD, "w:r");
	const reference = document.createElementNS(WORD, "w:commentReference");
	reference.setAttributeNS(WORD, "w:id", id);
	referenceRun.append(reference);
	parent.insertBefore(referenceRun, run.nextSibling);
	parent.insertBefore(end, referenceRun);
	const relPath = "word/_rels/document.xml.rels";
	const rels = zip.file(relPath)
		? parseXml(await zip.file(relPath)!.async("string"))
		: parseXml(`<Relationships xmlns="${REL}"/>`);
	if (
		![...rels.getElementsByTagNameNS(REL, "Relationship")].some((node) =>
			node.getAttribute("Type")?.endsWith("/comments"),
		)
	) {
		const rel = rels.createElementNS(REL, "Relationship");
		let number = 1;
		const ids = new Set(
			[...rels.getElementsByTagNameNS(REL, "Relationship")].map((node) =>
				node.getAttribute("Id"),
			),
		);
		while (ids.has("rIdDocs" + number)) number++;
		rel.setAttribute("Id", "rIdDocs" + number);
		rel.setAttribute(
			"Type",
			"http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments",
		);
		rel.setAttribute("Target", "comments.xml");
		rels.documentElement.append(rel);
		zip.file(relPath, serializeXml(rels));
	}
	const typesPath = "[Content_Types].xml";
	const types = zip.file(typesPath)
		? parseXml(await zip.file(typesPath)!.async("string"))
		: parseXml(
				'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
			);
	if (
		![...types.documentElement.children].some(
			(node) => node.getAttribute("PartName") === "/word/comments.xml",
		)
	) {
		const override = types.createElementNS(
			types.documentElement.namespaceURI,
			"Override",
		);
		override.setAttribute("PartName", "/word/comments.xml");
		override.setAttribute(
			"ContentType",
			"application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml",
		);
		types.documentElement.append(override);
		zip.file(typesPath, serializeXml(types));
	}
}
