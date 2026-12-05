import { Schema } from "prosemirror-model";
import { AllSelection, EditorState } from "prosemirror-state";
import { schema as basic } from "prosemirror-schema-basic";
import marks from "pptist/utils/prosemirror/schema/marks";
import {
	executeSlideFormatting,
	restoreSlideTextSelection,
	slideExtraStyle,
} from "../../src/office/formatting/slidesFormatting";

test("preserves whole-text selection through formatting and updates the supported marks and paragraph alignment", () => {
	const schema = new Schema({
		nodes: basic.spec.nodes.update("paragraph", {
			...basic.nodes.paragraph.spec,
			attrs: { align: { default: null } },
		}),
		marks,
	});
	const doc = schema.node("doc", null, [
		schema.node("paragraph", null, [
			schema.text("Styled text", [schema.marks.strong.create()]),
		]),
	]);
	let state = EditorState.create({
		schema,
		doc,
		selection: new AllSelection(doc),
	});
	const view = {
		get state() {
			return state;
		},
		dispatch(transaction: typeof state.tr) {
			state = state.apply(transaction);
		},
	};
	const saved = {
		anchor: state.selection.anchor,
		head: state.selection.head,
		textSelection: state.selection.toJSON(),
	};
	for (const [action, value] of [
		["underline"],
		["strikethrough"],
		["font-family", "Georgia"],
		["text-highlight", "#fde047"],
		["align-center"],
	]) {
		restoreSlideTextSelection(view, saved);
		expect(state.selection).toBeInstanceOf(AllSelection);
		executeSlideFormatting(view, action, value);
	}
	expect(slideExtraStyle(view)).toMatchObject({
		underline: true,
		strikethrough: true,
		fontFamily: "Georgia",
		highlight: "#fde047",
		alignment: "center",
	});
	expect(state.doc.textContent).toBe("Styled text");
	expect(
		state.doc.firstChild?.firstChild?.marks.some(
			(mark) => mark.type.name === "strong",
		),
	).toBe(true);
});
