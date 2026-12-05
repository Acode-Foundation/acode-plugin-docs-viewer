import type { SuperDoc } from "superdoc";
import { fontSizeInPoints } from "../fontSize";
import { paintedWordElement } from "./wordSurface";

interface WordFormatState {
	bold?: boolean | null;
	italic?: boolean | null;
	size?: number | null;
	color?: string | null;
}

export function wordFormatState(
	editor: NonNullable<SuperDoc["activeEditor"]>,
	includeSize = true,
	getElement = (position: number) => paintedWordElement(editor, position),
): WordFormatState {
	const { selection, doc } = editor.state;
	const styles = new Map<number, CSSStyleDeclaration | null>();
	const paintedStyle = (position: number) => {
		if (!includeSize) return null;
		if (!styles.has(position)) {
			const element = getElement(position);
			styles.set(
				position,
				element
					? element.ownerDocument.defaultView!.getComputedStyle(element)
					: null,
			);
		}
		return styles.get(position);
	};
	const paintedSize = (position: number) =>
		fontSizeInPoints(paintedStyle(position)?.fontSize);
	const paintedColor = (position: number) =>
		paintedStyle(position)?.color || null;
	if (selection.empty || !doc?.nodesBetween)
		return {
			bold: editor.isActive("bold"),
			italic: editor.isActive("italic"),
			color: editor.getAttributes("textStyle").color
				? String(editor.getAttributes("textStyle").color)
				: paintedColor(selection.head),
			size:
				fontSizeInPoints(editor.getAttributes("textStyle").fontSize) ??
				paintedSize(selection.head),
		};
	const bold = new Set<boolean>(),
		italic = new Set<boolean>(),
		size = new Set<number | null>(),
		color = new Set<string | null>();
	doc.nodesBetween(selection.from, selection.to, (node, position, parent) => {
		if (!node.isText) return;
		const marks = [...(parent?.marks || []), ...node.marks];
		bold.add(
			marks.some(
				(mark) => mark.type.name === "bold" && mark.attrs.value !== false,
			),
		);
		italic.add(
			marks.some(
				(mark) => mark.type.name === "italic" && mark.attrs.value !== false,
			),
		);
		if (includeSize && color.size < 2)
			color.add(
				marks.find((mark) => mark.type.name === "textStyle")?.attrs.color ||
					paintedColor(Math.max(selection.from, position)),
			);
		if (includeSize && size.size < 2)
			size.add(
				fontSizeInPoints(
					marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontSize,
				) ?? paintedSize(Math.max(selection.from, position)),
			);
	});
	const uniform = <T>(values: Set<T>) =>
		values.size === 1 ? [...values][0] : null;
	return {
		bold: uniform(bold),
		italic: uniform(italic),
		size: uniform(size),
		color: uniform(color),
	};
}
