// @vitest-environment jsdom
import { Schema } from "prosemirror-model";
import { EditorState, TextSelection } from "prosemirror-state";
import { wordFormatState } from "../src/engines/runtime/wordFormat";
import { caretFontBox } from "../src/engines/runtime/wordCaret";

it("reports mixed marks and sizes without flattening a mixed selection to false", () => {
	const schema = new Schema({
		nodes: {
			doc: { content: "paragraph+" },
			paragraph: { content: "text*" },
			text: {},
		},
		marks: { bold: {}, italic: {}, textStyle: { attrs: { fontSize: {} } } },
	});
	const doc = schema.node("doc", null, [
		schema.node("paragraph", null, [
			schema.text("Bold", [
				schema.mark("bold"),
				schema.mark("textStyle", { fontSize: "12pt" }),
			]),
			schema.text("Plain", [schema.mark("textStyle", { fontSize: "18pt" })]),
		]),
	]);
	let state = EditorState.create({ doc });
	state = state.apply(state.tr.setSelection(TextSelection.create(doc, 1, 10)));
	expect(wordFormatState({ state } as any)).toEqual({
		bold: null,
		italic: false,
		size: null,
		color: null,
	});
	state = state.apply(state.tr.setSelection(TextSelection.create(doc, 5, 1)));
	expect(wordFormatState({ state } as any)).toEqual({
		bold: true,
		italic: false,
		size: 12,
		color: null,
	});
});
it("sizes a caret by its font and aligns its baseline independently of line height", () => {
	expect(caretFontBox(50, 20, 16, 4)).toEqual({ top: 34, height: 20 });
	expect(caretFontBox(50, 10, 16, 4)).toEqual({ top: 42, height: 10 });
	expect(caretFontBox(150, 20, 16, 4)).toEqual({ top: 134, height: 20 });
});

it("resolves inherited point sizes from painted text and normalizes equivalent units", () => {
	const text = document.createElement("span");
	text.style.fontSize = "16px";
	text.style.color = "rgb(20, 40, 60)";
	document.body.append(text);
	const editor = {
		state: { selection: { empty: true, head: 1 } },
		getAttributes: () => ({}),
		isActive: () => false,
		presentationEditor: { getElementAtPos: vi.fn(() => text) },
	};
	expect(wordFormatState(editor as any)).toMatchObject({
		size: 12,
		color: "rgb(20, 40, 60)",
	});
	editor.getAttributes = () => ({ fontSize: "18pt", color: "#123456" });
	expect(wordFormatState(editor as any)).toMatchObject({
		size: 18,
		color: "#123456",
	});
	expect(editor.presentationEditor.getElementAtPos).toHaveBeenCalledOnce();
	text.remove();
});
