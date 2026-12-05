import type JSZip from "jszip";
import { parseXml, serializeXml } from "./archive";

export const NS = {
	a: "http://schemas.openxmlformats.org/drawingml/2006/main",
	p: "http://schemas.openxmlformats.org/presentationml/2006/main",
	r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
	rel: "http://schemas.openxmlformats.org/package/2006/relationships",
	ct: "http://schemas.openxmlformats.org/package/2006/content-types",
};
export const descendants = (node: Element | Document, name: string) =>
	Array.from(node.getElementsByTagNameNS("*", name));
export const first = (node: Element | Document | undefined, name: string) =>
	node ? descendants(node, name)[0] : undefined;
export const children = (node: Element | undefined, name?: string) =>
	Array.from(node?.children || []).filter(
		(child) => !name || child.localName === name,
	);
export const value = (node: Element | undefined, fallback = "") =>
	node?.getAttribute("val") ?? fallback;
export function partPath(owner: string, target: string) {
	const segments = target.startsWith("/") ? [] : owner.split("/").slice(0, -1);
	for (const segment of target.split("/")) {
		if (segment === "..") segments.pop();
		else if (segment && segment !== ".") segments.push(segment);
	}
	return segments.join("/");
}
export const relsPath = (part: string) =>
	part.replace(/([^/]+)$/, "_rels/$1.rels");
export async function xmlPart(zip: JSZip, path: string) {
	const file = zip.file(path);
	return file ? parseXml(await file.async("string")) : undefined;
}
export async function relationships(zip: JSZip, part: string) {
	const xml = await xmlPart(zip, relsPath(part));
	return new Map(
		(xml ? descendants(xml, "Relationship") : []).map((rel) => [
			rel.getAttribute("Id")!,
			{
				path: partPath(part, rel.getAttribute("Target") || ""),
				type: rel.getAttribute("Type") || "",
				external: rel.getAttribute("TargetMode") === "External",
			},
		]),
	);
}
export async function slideParts(zip: JSZip) {
	const xml = await xmlPart(zip, "ppt/presentation.xml");
	if (!xml) throw Error("The presentation is missing its slide list.");
	const rels = await relationships(zip, "ppt/presentation.xml");
	return descendants(xml, "sldId").map((slide) => {
		const ref = rels.get(slide.getAttributeNS(NS.r, "id") || "");
		if (!ref || ref.external || !zip.file(ref.path))
			throw Error("The slide reference is invalid.");
		return ref.path;
	});
}
export function element(
	xml: Document,
	ns: keyof typeof NS,
	name: string,
	attrs: Record<string, string | number> = {},
) {
	const result = xml.createElementNS(
		NS[ns],
		ns === "rel" || ns === "ct" ? name : `${ns}:${name}`,
	);
	for (const [key, val] of Object.entries(attrs))
		result.setAttribute(key, String(val));
	return result;
}
export function writePart(zip: JSZip, path: string, xml: Document) {
	zip.file(path, serializeXml(xml));
}
