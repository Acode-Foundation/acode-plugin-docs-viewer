// @vitest-environment jsdom
import { Schema } from "prosemirror-model";
import {
	EditorState,
	TextSelection,
	NodeSelection,
	AllSelection,
} from "prosemirror-state";
import { wordSelectionClass } from "../src/engines/runtime/wordSelection";
import { createWordInput } from "../src/engines/runtime/wordInput";

beforeAll(() => {
	vi.stubGlobal(
		"DataTransfer",
		class {
			data = new Map<string, string>();
			setData(type: string, value: string) {
				this.data.set(type, value);
			}
			getData(type: string) {
				return this.data.get(type) || "";
			}
		},
	);
	vi.stubGlobal(
		"ClipboardEvent",
		class extends Event {
			clipboardData: unknown;
			constructor(type: string, options: { clipboardData: unknown }) {
				super(type);
				this.clipboardData = options.clipboardData;
			}
		},
	);
});
afterAll(() => vi.unstubAllGlobals());
const schema = new Schema({
	nodes: {
		doc: { content: "paragraph+" },
		paragraph: { content: "(text|image)*" },
		text: { inline: true },
		image: { inline: true, group: "inline", atom: true },
	},
});
function fixture(text = "A😀 café line") {
	let state = EditorState.create({
		doc: schema.node("doc", null, [
			schema.node("paragraph", null, schema.text(text)),
		]),
	});
	let editable = true;
	const handler = vi.fn(() => false);
	const view = {
		get state() {
			return state;
		},
		composing: false,
		dom: document.createElement("div"),
		dispatch: (tr: typeof state.tr) => {
			state = state.apply(tr);
		},
		pasteText: vi.fn(),
		someProp: (_: string, run: (fn: typeof handler) => unknown) => run(handler),
	};
	const select = (from: number, to = from) =>
		view.dispatch(
			state.tr.setSelection(TextSelection.create(state.doc, from, to)),
		);
	const editor = {
		get state() {
			return state;
		},
		view,
		commands: {
			setTextSelection: ({ from, to }: { from: number; to: number }) =>
				select(from, to),
			selectAll: () =>
				view.dispatch(state.tr.setSelection(new AllSelection(state.doc))),
			insertTabChar: () => view.dispatch(state.tr.insertText("\t")),
		},
		focus: vi.fn(),
		coordsAtPos: vi.fn(() => ({ left: 50, top: 20, bottom: 40 })),
		posAtCoords: vi.fn(({ left, top }: { left: number; top: number }) => ({
			pos:
				left < 5
					? 1
					: left > 100
						? text.length + 1
						: top > 40
							? text.length
							: 2,
		})),
		presentationEditor: { scrollToPosition: vi.fn() },
	};
	const input = createWordInput(
		() =>
			editor as unknown as ReturnType<Parameters<typeof createWordInput>[0]>,
		() => editable,
	);
	return {
		input,
		editor,
		view,
		handler,
		select,
		state: () => state,
		protect: () => {
			editable = false;
		},
	};
}

it("inserts at the selection and navigates/deletes whole graphemes without browser default events", async () => {
	const f = fixture();
	f.select(2);
	await f.input({ type: "key", key: "ArrowRight" });
	expect(f.state().selection.head).toBe(4);
	await f.input({ type: "key", key: "ArrowLeft", shiftKey: true });
	expect([f.state().selection.anchor, f.state().selection.head]).toEqual([
		4, 2,
	]);
	await f.input({ type: "text", text: "B" });
	expect(f.state().doc.textContent).toBe("AB café line");
	await f.input({ type: "key", key: "Delete" });
	expect(f.state().doc.textContent).toBe("ABcafé line");
	await f.input({ type: "key", key: "Backspace" });
	expect(f.state().doc.textContent).toBe("Acafé line");
});

it("uses the engine layout and keymaps for navigation and structural input", async () => {
	const f = fixture();
	f.select(3);
	await f.input({ type: "key", key: "Home" });
	expect(f.state().selection.head).toBe(1);
	await f.input({ type: "key", key: "End" });
	expect(f.state().selection.head).toBe(14);
	f.select(1);
	await f.input({ type: "key", key: "ArrowDown", shiftKey: true });
	expect(f.state().selection.anchor).toBe(1);
	expect(f.state().selection.head).toBe(13);
	f.handler.mockReturnValue(true);
	await f.input({ type: "key", key: "Tab" });
	expect(f.state().doc.textContent).not.toContain("\t");
	expect(f.handler).toHaveBeenLastCalledWith(
		f.view,
		expect.objectContaining({ key: "Tab" }),
	);
	await f.input({ type: "text", text: "one\ntwo" });
	expect(f.view.pasteText).toHaveBeenCalledWith(
		"one\ntwo",
		expect.objectContaining({ type: "paste" }),
	);
	expect(
		(
			f.view.pasteText.mock.calls[0][1] as ClipboardEvent
		).clipboardData?.getData("text/plain"),
	).toBe("one\ntwo");
});

it("preserves composing or protected content, and focuses only for explicit input", async () => {
	const f = fixture();
	expect(f.editor.focus).not.toHaveBeenCalled();
	f.view.composing = true;
	await f.input({ type: "text", text: "blocked" });
	f.view.composing = false;
	await f.input({ type: "key", key: "a", ctrlKey: true });
	expect(f.state().selection.to - f.state().selection.from).toBe(
		f.state().doc.content.size,
	);
	f.protect();
	await f.input({ type: "text", text: "blocked" });
	expect(f.state().doc.textContent).toBe("A😀 café line");
	expect(f.editor.focus).toHaveBeenCalledTimes(1);
});

it("navigates out of selected images and restores selections across different classes", async () => {
	const f = fixture();
	const tr = f.state().tr.insert(2, schema.node("image"));
	tr.setSelection(NodeSelection.create(tr.doc, 2));
	f.view.dispatch(tr);
	const image = f.state().selection.toJSON();
	await f.input({ type: "key", key: "ArrowRight" });
	expect(f.state().selection).toBeInstanceOf(TextSelection);
	expect(f.state().selection.head).toBe(3);
	const restored = wordSelectionClass(f.state().selection).fromJSON(
		f.state().doc,
		image,
	);
	expect(restored).toBeInstanceOf(NodeSelection);
	expect(restored.from).toBe(2);
});

it("normalizes whole-document selection endpoints before placing a text caret", async () => {
	const f = fixture();
	await f.input({ type: "key", key: "a", ctrlKey: true });
	await f.input({ type: "key", key: "ArrowLeft" });
	expect(f.state().selection.head).toBe(1);
	await f.input({ type: "text", text: "X" });
	expect(f.state().doc.textContent).toBe("XA😀 café line");
});
