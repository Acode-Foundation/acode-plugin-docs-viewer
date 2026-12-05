import { toggleMark } from "prosemirror-commands";
import { type EditorState, Selection, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { fontFamilies } from "./formattingTools";

export function slideExtraStyle(view?: {
	state: Pick<EditorState, "doc" | "selection" | "storedMarks">;
}) {
	if (!view) return {};
	const { selection, doc, storedMarks } = view.state;
	const values: Record<string, Set<unknown>> = {
		underline: new Set(),
		strikethrough: new Set(),
		fontFamily: new Set(),
		highlight: new Set(),
		alignment: new Set(),
	};
	const collect = (marks: typeof storedMarks) => {
		for (const property of ["underline", "strikethrough"])
			values[property].add(
				Boolean(marks?.some((mark) => mark.type.name === property)),
			);
		values.fontFamily.add(
			marks?.find((mark) => mark.type.name === "fontname")?.attrs.fontname ||
				"Arial",
		);
		values.highlight.add(
			marks?.find((mark) => mark.type.name === "backcolor")?.attrs.backcolor ||
				"#ffffff",
		);
	};
	if (selection.empty) {
		collect(storedMarks || selection.$from.marks());
		values.alignment.add(selection.$from.parent.attrs.align || "left");
	} else
		doc.nodesBetween(selection.from, selection.to, (node) => {
			if (node.isText) collect(node.marks);
			if (node.isTextblock) values.alignment.add(node.attrs.align || "left");
		});
	return Object.fromEntries(
		Object.entries(values).map(([key, set]) => [
			key,
			set.size === 1 ? [...set][0] : null,
		]),
	);
}

export function executeSlideFormatting(
	view: Pick<EditorView, "state" | "dispatch">,
	action: string,
	value?: unknown,
) {
	const { schema, selection } = view.state;
	if (action === "underline" || action === "strikethrough")
		return toggleMark(schema.marks[action])(view.state, view.dispatch);
	let transaction = view.state.tr;
	if (action.startsWith("align-")) {
		const alignment = action.slice(6);
		if (!["left", "center", "right", "justify"].includes(alignment)) return;
		view.state.doc.nodesBetween(
			selection.from,
			selection.to,
			(node, position) => {
				if (node.isTextblock)
					transaction = transaction.setNodeMarkup(position, undefined, {
						...node.attrs,
						align: alignment,
					});
			},
		);
	} else {
		const family =
			action === "font-family" && fontFamilies.includes(String(value));
		const highlight =
			action === "text-highlight" && /^#[a-f\d]{6}$/i.test(String(value));
		if (!family && !highlight) return;
		const mark = family
			? schema.marks.fontname.create({ fontname: String(value) })
			: schema.marks.backcolor.create({ backcolor: String(value) });
		transaction = selection.empty
			? transaction.addStoredMark(mark)
			: transaction.addMark(selection.from, selection.to, mark);
	}
	view.dispatch(transaction);
}

export function restoreSlideTextSelection(
	view: Pick<EditorView, "state" | "dispatch">,
	value: {
		anchor?: number;
		head?: number;
		textSelection?: ReturnType<Selection["toJSON"]>;
	},
) {
	const selection = value.textSelection
		? Selection.fromJSON(view.state.doc, value.textSelection)
		: TextSelection.create(view.state.doc, value.anchor ?? 1, value.head ?? 1);
	view.dispatch(view.state.tr.setSelection(selection));
}
