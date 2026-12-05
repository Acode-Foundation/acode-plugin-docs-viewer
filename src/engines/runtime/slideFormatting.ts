import type { EditorState } from "prosemirror-state";
import type { Mark } from "prosemirror-model";
export function slideFormatting(
	view:
		| { state: Pick<EditorState, "doc" | "selection" | "storedMarks"> }
		| undefined,
	fallback: number,
	defaultColor = "#222222",
) {
	const sizes = new Set<number>(),
		bold = new Set<boolean>(),
		italic = new Set<boolean>(),
		colors = new Set<string>();
	const collect = (marks: readonly Mark[]) => {
		const size = parseFloat(
			marks.find((mark) => mark.type.name === "fontsize")?.attrs.fontsize ||
				String(fallback),
		);
		sizes.add(Number.isFinite(size) ? size : fallback);
		colors.add(
			marks.find((mark) => mark.type.name === "forecolor")?.attrs.color ||
				defaultColor,
		);
		bold.add(marks.some((mark) => mark.type.name === "strong"));
		italic.add(marks.some((mark) => mark.type.name === "em"));
	};
	if (view) {
		const { selection, storedMarks, doc } = view.state;
		if (selection.empty) collect(storedMarks || selection.$from.marks());
		else
			doc.nodesBetween(selection.from, selection.to, (node) => {
				if (node.isText) collect(node.marks);
			});
	}
	if (!sizes.size) collect([]);
	return {
		size: sizes.size === 1 ? [...sizes][0] : null,
		color: colors.size === 1 ? [...colors][0] : null,
		bold: bold.size > 1 ? ("mixed" as const) : [...bold][0],
		italic: italic.size > 1 ? ("mixed" as const) : [...italic][0],
	};
}
