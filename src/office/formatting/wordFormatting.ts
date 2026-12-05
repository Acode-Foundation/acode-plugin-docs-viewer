import type { WordEditor } from "../../engines/runtime/wordSurface";
import { fontFamilies } from "./formattingTools";

export function wordExtraStyle(editor?: WordEditor | null) {
	if (!editor) return {};
	const marks = { underline: "underline", strikethrough: "strike" };
	const paragraph = editor.getAttributes("paragraph");
	const properties = paragraph.paragraphProperties as
		| { justification?: string }
		| undefined;
	const alignment = paragraph.textAlign || properties?.justification || "left";
	const style: Record<string, unknown> = {
		fontFamily: editor.getAttributes("textStyle").fontFamily,
		highlight: editor.getAttributes("highlight").color,
		alignment: alignment === "both" ? "justify" : alignment,
	};
	for (const [property, mark] of Object.entries(marks)) {
		const values = new Set<boolean>();
		const { selection, doc } = editor.state;
		if (selection.empty) values.add(editor.isActive(mark));
		else
			doc.nodesBetween(selection.from, selection.to, (node) => {
				if (node.isText)
					values.add(
						node.marks.some(
							(item) => item.type.name === mark && item.attrs.value !== false,
						),
					);
			});
		style[property] = values.size === 1 ? [...values][0] : null;
	}
	return style;
}

export function executeWordFormatting(
	editor: WordEditor,
	action: string,
	value?: unknown,
) {
	if (action === "underline")
		editor.commands[
			editor.isActive("underline") ? "unsetUnderline" : "setUnderline"
		]();
	else if (action === "strikethrough")
		editor.commands[editor.isActive("strike") ? "unsetStrike" : "setStrike"]();
	else if (action === "font-family" && fontFamilies.includes(String(value)))
		editor.commands.setFontFamily(String(value));
	else if (action === "text-highlight" && /^#[a-f\d]{6}$/i.test(String(value)))
		editor.commands.setHighlight(String(value));
	else if (
		action.startsWith("align-") &&
		["left", "center", "right", "justify"].includes(action.slice(6))
	)
		editor.commands.setTextAlign(action.slice(6));
}
