import JSZip from "jszip";
export const OFFICE_LIMIT = 100 * 1024 * 1024;
export async function openArchive(bytes: ArrayBuffer) {
	if (bytes.byteLength > OFFICE_LIMIT)
		throw Error("The document exceeds 100 MB.");
	const zip = await JSZip.loadAsync(bytes);
	const files = Object.values(zip.files);
	if (files.length > 10000)
		throw Error("This document has too many archive entries.");
	let expanded = 0;
	for (const file of files) {
		const entry = file as typeof file & {
			_data?: { uncompressedSize: number };
		};
		expanded += entry._data?.uncompressedSize || 0;
		if (expanded > OFFICE_LIMIT * 2)
			throw Error("The expanded document exceeds 200 MB.");
	}
	return zip;
}
export function parseXml(text: string) {
	const xml = new DOMParser().parseFromString(text, "application/xml");
	if (xml.getElementsByTagName("parsererror").length || xml.doctype)
		throw Error("The document contains invalid or unsupported XML.");
	return xml;
}
export function serializeXml(xml: Document) {
	return new XMLSerializer().serializeToString(xml);
}
export async function archiveBytes(zip: JSZip) {
	return zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
}
export async function safePreviewBytes(zip: JSZip) {
	const preview = new JSZip();
	for (const [name, part] of Object.entries(zip.files)) {
		if (part.dir) continue;
		if (/\.rels$/i.test(name)) {
			const xml = parseXml(await part.async("string"));
			for (const rel of [...xml.getElementsByTagNameNS("*", "Relationship")])
				if (rel.getAttribute("TargetMode") === "External") rel.remove();
			preview.file(name, serializeXml(xml));
		} else if (/\.html?$/i.test(name)) {
			preview.file(name, "");
		} else preview.file(name, await part.async("uint8array"));
	}
	return archiveBytes(preview);
}
