// @vitest-environment jsdom
import { Schema } from "prosemirror-model";
import { EditorState, TextSelection, NodeSelection } from "prosemirror-state";
import { history, undo, redo, undoDepth } from "prosemirror-history";
import {
	canRunParagraphCommand,
	runParagraphCommand,
} from "../src/engines/runtime/wordParagraphs";

const schema = new Schema({
	nodes: {
		doc: { content: "(paragraph|cell)+" },
		cell: { content: "paragraph+" },
		paragraph: {
			content: "(text|image|run)*",
			attrs: {
				paraId: { default: null },
				sdBlockId: { default: null },
				style: { default: null },
			},
		},
		text: {},
		run: { inline: true, content: "(text|image)*" },
		image: {
			inline: true,
			attrs: {
				sdImageId: { default: null },
				src: { default: null },
				id: { default: null },
				originalDrawingChildren: { default: null },
			},
		},
	},
	marks: { bold: {} },
});
const p = (text: string) =>
	schema.node(
		"paragraph",
		{ paraId: text, sdBlockId: text, style: "Heading1" },
		text ? schema.text(text, [schema.mark("bold")]) : undefined,
	);
function fixture(nodes = [p("one"), p("two"), p("three")]) {
	let state = EditorState.create({
		doc: schema.node("doc", null, nodes),
		plugins: [history()],
	});
	const dispatch = (tr: typeof state.tr) => {
		state = state.apply(tr);
	};
	const editor = {
		get state() {
			return state;
		},
		view: { dispatch, composing: false },
		presentationEditor: { scrollToPosition: vi.fn() },
	};
	return {
		editor: editor as any,
		state: () => state,
		dispatch,
		select: (anchor: number, head = anchor) =>
			dispatch(
				state.tr.setSelection(TextSelection.create(state.doc, anchor, head)),
			),
		undo: () => undo(state, dispatch),
		redo: () => redo(state, dispatch),
		text: () => state.doc.content.content.map((n) => n.textContent),
	};
}
it("copies formatted paragraphs with fresh identities and restores backward selection in one undo step", () => {
	const f = fixture();
	f.select(9, 6);
	const original = f.state().doc;
	expect(runParagraphCommand(f.editor, "copylinesup")).toBe(true);
	expect(f.text()).toEqual(["one", "two", "two", "three"]);
	expect(f.state().selection.anchor).toBe(9);
	expect(f.state().selection.head).toBe(6);
	expect(f.state().doc.child(1).attrs.paraId).not.toBe("two");
	expect(f.state().doc.child(1).attrs.style).toBe("Heading1");
	expect(f.state().doc.child(1).firstChild!.marks[0].type.name).toBe("bold");
	expect(undoDepth(f.state())).toBe(1);
	f.undo();
	expect(f.state().doc.eq(original)).toBe(true);
	f.redo();
	expect(f.text()).toEqual(["one", "two", "two", "three"]);
});
it("moves a contiguous selection up/down, preserves identities, and isolates consecutive operations", () => {
	const f = fixture();
	f.select(7);
	runParagraphCommand(f.editor, "movelinesup");
	expect(f.text()).toEqual(["two", "one", "three"]);
	expect(f.state().selection.head).toBe(2);
	expect(f.state().doc.firstChild!.attrs.paraId).toBe("two");
	runParagraphCommand(f.editor, "movelinesdown");
	expect(f.text()).toEqual(["one", "two", "three"]);
	expect(undoDepth(f.state())).toBe(2);
	f.undo();
	expect(f.text()).toEqual(["two", "one", "three"]);
	f.undo();
	expect(f.text()).toEqual(["one", "two", "three"]);
	f.select(2, 8);
	runParagraphCommand(f.editor, "movelinesdown");
	expect(f.text()).toEqual(["three", "one", "two"]);
});
it("does not cross containers, copy object selections, or mutate while composing", () => {
	const f = fixture([
		p("one"),
		schema.node("cell", null, [p("inside"), p("last")]),
		p("after"),
	]);
	f.select(2);
	expect(canRunParagraphCommand(f.editor, "movelinesup")).toBe(false);
	expect(canRunParagraphCommand(f.editor, "movelinesdown")).toBe(false);
	f.select(7);
	expect(canRunParagraphCommand(f.editor, "movelinesup")).toBe(false);
	expect(runParagraphCommand(f.editor, "movelinesdown")).toBe(true);
	expect(f.state().doc.child(1).textContent).toBe("lastinside");
	f.select(2, 15);
	expect(canRunParagraphCommand(f.editor, "copylinesdown")).toBe(false);
	f.dispatch(f.state().tr.setSelection(NodeSelection.create(f.state().doc, 0)));
	expect(canRunParagraphCommand(f.editor, "copylinesup")).toBe(false);
	f.select(2);
	f.editor.view.composing = true;
	expect(runParagraphCommand(f.editor, "copylinesdown")).toBe(false);
});
it("excludes an untouched next paragraph, supports empty paragraphs and retains image media", () => {
	const image = schema.node("image", {
		src: "word/media/image1.png",
		sdImageId: "old",
		id: "4",
		originalDrawingChildren: [
			{
				xml: {
					name: "wp:docPr",
					attributes: { id: "4", descr: "Preserve description" },
				},
			},
		],
	});
	const f = fixture([
		p(""),
		schema.node("paragraph", null, [schema.text("x"), image]),
		p("last"),
	]);
	f.select(1, 3);
	runParagraphCommand(f.editor, "copylinesdown");
	expect(f.text()).toEqual(["", "", "x", "last"]);
	f.select(5);
	runParagraphCommand(f.editor, "copylinesdown");
	const copy = f.state().doc.child(3).lastChild!;
	expect(copy.attrs.src).toBe("word/media/image1.png");
	expect(copy.attrs.sdImageId).not.toBe("old");
	expect(copy.attrs.id).toBe("1");
	expect(copy.attrs.originalDrawingChildren[0].xml.attributes).toEqual({
		id: "1",
		descr: "Preserve description",
	});
	expect(image.attrs.originalDrawingChildren[0].xml.attributes.id).toBe("4");
});

it("finds the paragraph outside SuperDoc's nested run nodes, including next-run boundaries", () => {
	const para = (text: string) =>
		schema.node("paragraph", null, [
			schema.node("run", null, schema.text(text)),
		]);
	const f = fixture([para("one"), para("two"), para("three")]);
	f.select(10);
	expect(runParagraphCommand(f.editor, "movelinesup")).toBe(true);
	expect(f.text()).toEqual(["two", "one", "three"]);
	expect(f.state().selection.head).toBe(3);
	f.undo();
	f.select(2, 9);
	runParagraphCommand(f.editor, "copylinesdown");
	expect(f.text()).toEqual(["one", "one", "two", "three"]);
});
