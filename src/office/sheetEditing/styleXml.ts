import { children, descendants, first, value } from "../ooxml";
import type { CellStyle } from "./types";

export default function readStyle(
	styles: Document,
	index: number,
	theme: string[] = [],
): CellStyle {
	const xf = children(first(styles, "cellXfs"))[index];
	const fontId = Number(xf?.getAttribute("fontId") || 0);
	const font = children(first(styles, "fonts"))[fontId];
	const color = readColor(first(font, "color"), theme);
	const fill = children(first(styles, "fills"))[
		Number(xf?.getAttribute("fillId") || 0)
	];
	const alignment = first(xf, "alignment");
	return {
		fontFamily: value(first(font, "name"), "Calibri"),
		fontSize: Number(value(first(font, "sz"), "11")),
		bold: enabled(first(font, "b")),
		italic: enabled(first(font, "i")),
		underline: enabled(first(font, "u")),
		strikethrough: enabled(first(font, "strike")),
		color: usesDefaultTextColor(font, fontId) ? undefined : color,
		fill: readColor(first(fill, "fgColor"), theme),
		horizontal:
			(alignment?.getAttribute("horizontal") as CellStyle["horizontal"]) ||
			undefined,
		vertical:
			alignment?.getAttribute("vertical") === "center"
				? "middle"
				: (alignment?.getAttribute("vertical") as CellStyle["vertical"]) ||
					undefined,
		wrapText: alignment?.getAttribute("wrapText") === "1",
	};
}

export function usesDefaultTextColor(
	font: Element | undefined,
	fontId: number,
) {
	const color = first(font, "color");
	return (
		(color?.getAttribute("theme") === "1" &&
			!Number(color.getAttribute("tint"))) ||
		(fontId === 0 &&
			["000000", "ffffff"].includes(
				color?.getAttribute("rgb")?.slice(-6).toLowerCase() || "",
			))
	);
}

export function themeColors(xml?: Document) {
	const scheme = xml && descendants(xml, "clrScheme")[0];
	return [
		"lt1",
		"dk1",
		"lt2",
		"dk2",
		"accent1",
		"accent2",
		"accent3",
		"accent4",
		"accent5",
		"accent6",
		"hlink",
		"folHlink",
	].map((name) => {
		const node = scheme && descendants(scheme, name)[0]?.children[0];
		return `#${node?.getAttribute("lastClr") || node?.getAttribute("val") || "000000"}`;
	});
}

function enabled(node?: Element) {
	return Boolean(
		node && !["0", "false", "none"].includes(node.getAttribute("val") || ""),
	);
}
function readColor(node: Element | undefined, theme: string[]) {
	if (!node) return undefined;
	const rgb = node.getAttribute("rgb");
	let color: string | undefined = rgb
		? `#${rgb.slice(-6)}`
		: theme[Number(node.getAttribute("theme"))];
	if (!rgb && !node.hasAttribute("theme")) color = undefined;
	const tint = Number(node.getAttribute("tint") || 0);
	if (!color || !tint) return color;
	return (
		"#" +
		[1, 3, 5]
			.map((offset) => {
				const channel = Number.parseInt(color.slice(offset, offset + 2), 16);
				return Math.round(
					tint < 0 ? channel * (1 + tint) : channel + (255 - channel) * tint,
				)
					.toString(16)
					.padStart(2, "0");
			})
			.join("")
	);
}
