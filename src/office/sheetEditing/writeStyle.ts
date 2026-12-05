import { children, first } from "../ooxml";
import { usesDefaultTextColor } from "./styleXml";
import type { CellStyle } from "./types";

export default function createStyleWriter(xml: Document) {
	const fonts = first(xml, "fonts");
	const fills = first(xml, "fills");
	const formats = first(xml, "cellXfs");
	if (
		!fonts ||
		!fills ||
		!formats ||
		!fonts.children.length ||
		!formats.children.length
	)
		throw Error("The workbook stylesheet is incomplete.");
	const cache = new Map<string, number>();
	return (base: number, patch: CellStyle) => {
		if (!Object.keys(patch).length) return base;
		const key = `${base}:${JSON.stringify(Object.fromEntries(Object.entries(patch).sort()))}`;
		const cached = cache.get(key);
		if (cached !== undefined) return cached;
		const format = (children(formats)[base] || children(formats)[0]).cloneNode(
			true,
		) as Element;
		if (
			[
				"color",
				"fontFamily",
				"fontSize",
				"bold",
				"italic",
				"underline",
				"strikethrough",
			].some((key) => key in patch)
		) {
			const fontId = Number(format.getAttribute("fontId") || 0);
			const font = children(fonts)[fontId].cloneNode(true) as Element;
			if (patch.color === undefined && usesDefaultTextColor(font, fontId))
				first(font, "color")?.remove();
			for (const [property, tag] of [
				["fontFamily", "name"],
				["fontSize", "sz"],
				["bold", "b"],
				["italic", "i"],
				["underline", "u"],
				["strikethrough", "strike"],
				["color", "color"],
			] as const) {
				const next = patch[property];
				if (next === undefined) continue;
				first(font, tag)?.remove();
				if (next === false || next === null) continue;
				const node = xml.createElementNS(font.namespaceURI, tag);
				if (property === "color")
					node.setAttribute(
						"rgb",
						`FF${String(next).replace("#", "").toUpperCase()}`,
					);
				else if (typeof next !== "boolean")
					node.setAttribute("val", String(next));
				font.append(node);
			}
			format.setAttribute("fontId", String(append(fonts, font)));
			format.setAttribute("applyFont", "1");
		}
		if (patch.fill !== undefined) {
			const fill = xml.createElementNS(fills.namespaceURI, "fill"),
				pattern = xml.createElementNS(fills.namespaceURI, "patternFill"),
				color = xml.createElementNS(fills.namespaceURI, "fgColor");
			pattern.setAttribute(
				"patternType",
				patch.fill === null ? "none" : "solid",
			);
			if (patch.fill !== null) {
				color.setAttribute(
					"rgb",
					`FF${patch.fill.replace("#", "").toUpperCase()}`,
				);
				pattern.append(color);
			}
			fill.append(pattern);
			format.setAttribute("fillId", String(append(fills, fill)));
			format.setAttribute("applyFill", "1");
		}
		if (
			patch.horizontal !== undefined ||
			patch.vertical !== undefined ||
			patch.wrapText !== undefined
		) {
			const alignment =
				first(format, "alignment") ??
				xml.createElementNS(format.namespaceURI, "alignment");
			if (patch.horizontal)
				alignment.setAttribute("horizontal", patch.horizontal);
			if (patch.vertical)
				alignment.setAttribute(
					"vertical",
					patch.vertical === "middle" ? "center" : patch.vertical,
				);
			if (patch.wrapText !== undefined)
				alignment.setAttribute("wrapText", patch.wrapText ? "1" : "0");
			format.append(alignment);
			format.setAttribute("applyAlignment", "1");
		}
		const index = append(formats, format);
		cache.set(key, index);
		return index;
	};
}

function append(parent: Element, child: Element) {
	const index = parent.children.length;
	parent.append(child);
	parent.setAttribute("count", String(index + 1));
	return index;
}
