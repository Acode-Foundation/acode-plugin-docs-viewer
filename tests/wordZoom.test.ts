// @vitest-environment jsdom
import { installWordZoom } from "../src/engines/runtime/wordZoom";
import type { PinchViewport } from "../src/viewport/pinch";
import { Schema } from "prosemirror-model";
import { EditorState, TextSelection, NodeSelection } from "prosemirror-state";
const capture = vi.hoisted(() => ({
	options: null as PinchViewport | null,
	dispose: vi.fn(),
}));
vi.mock("../src/viewport/pinch", () => ({
	installPinchZoom: (options: PinchViewport) => {
		capture.options = options;
		return capture.dispose;
	},
}));
function fixture() {
	const viewport = document.createElement("div");
	viewport.innerHTML =
		'<div><div class="presentation-editor__pages"></div><div class="overlay"></div></div>';
	document.body.append(viewport);
	const pages = viewport.querySelector<HTMLElement>(
			".presentation-editor__pages",
		)!,
		overlay = viewport.querySelector<HTMLElement>(".overlay")!;
	Object.defineProperties(pages, {
		offsetWidth: { value: 600 },
		offsetHeight: { value: 800 },
	});
	const schema = new Schema({
		nodes: {
			doc: { content: "paragraph+" },
			paragraph: { content: "text*" },
			text: {},
		},
	});
	const doc = schema.node("doc", null, [
		schema.node("paragraph", null, schema.text("Selection")),
	]);
	let state = EditorState.create({ doc });
	state = state.apply(state.tr.setSelection(TextSelection.create(doc, 8, 2)));
	const active = {
		get state() {
			return state;
		},
		view: {
			dom: document.createElement("div"),
			dispatch: vi.fn((tr) => {
				state = state.apply(tr);
			}),
		},
		presentationEditor: {
			overlayElement: overlay,
			on: vi.fn((name, fn) => events.set(name, fn)),
			off: vi.fn((name, fn) => {
				if (events.get(name) === fn) events.delete(name);
			}),
		},
	};
	const events = new Map<string, () => void>();
	let zoom = 100,
		revision = 0;
	const editor = {
		activeEditor: active,
		getZoomState: () => ({ value: zoom }),
		setZoom: vi.fn((v) => {
			zoom = v;
		}),
	};
	const dispose = installWordZoom(editor as any, viewport, () => revision);
	return {
		viewport,
		pages,
		overlay,
		editor,
		active,
		events,
		dispose,
		options: capture.options!,
		edit: () => revision++,
	};
}
afterEach(() => document.body.replaceChildren());
it("scales pages and caret/highlights together and waits for engine layout before finishing", async () => {
	const f = fixture();
	f.options.setScale(1.5);
	expect(f.pages.style.transform).toBe("scale(1.5)");
	expect(f.overlay.style.transform).toBe(f.pages.style.transform);
	const done = vi.fn();
	const controller = new AbortController();
	const commit = Promise.resolve(
		f.options.commitScale!(1.5, controller.signal),
	).then(done);
	expect(f.editor.setZoom).toHaveBeenCalledExactlyOnceWith(150);
	await Promise.resolve();
	expect(done).not.toHaveBeenCalled();
	f.events.get("layoutUpdated")!();
	await commit;
	expect(done).toHaveBeenCalledOnce();
	expect(f.events.size).toBe(0);
	f.dispose();
});
it("preserves backward and object selections and ignores obsolete restoration/layout callbacks", async () => {
	const f = fixture();
	const snapshot = f.active.state.selection.toJSON(),
		restore = f.options.captureInput!();
	f.active.view.dispatch(
		f.active.state.tr.setSelection(NodeSelection.create(f.active.state.doc, 0)),
	);
	restore();
	expect(f.active.state.selection.toJSON()).toEqual(snapshot);
	const object = NodeSelection.create(f.active.state.doc, 0);
	f.active.view.dispatch(f.active.state.tr.setSelection(object));
	const restoreObject = f.options.captureInput!();
	f.active.view.dispatch(
		f.active.state.tr.setSelection(TextSelection.create(f.active.state.doc, 1)),
	);
	restoreObject();
	expect(f.active.state.selection.toJSON()).toEqual(object.toJSON());
	const stale = f.options.captureInput!();
	f.edit();
	f.active.view.dispatch(
		f.active.state.tr.setSelection(TextSelection.create(f.active.state.doc, 1)),
	);
	stale();
	expect(f.active.state.selection.toJSON().type).toBe("text");
	const controller = new AbortController();
	f.options.captureInput!();
	const commit = f.options.commitScale!(2, controller.signal);
	controller.abort();
	await commit;
	expect(f.events.size).toBe(0);
	f.dispose();
});

it("waits beyond layoutUpdated for the caret paint, skips unchanged zoom, and rejects revision changes", async () => {
	vi.useFakeTimers();
	try {
		const f = fixture(),
			controller = new AbortController(),
			done = vi.fn();
		const commit = Promise.resolve(
			f.options.commitScale!(1.2, controller.signal),
		).then(done);
		f.events.get("layoutUpdated")!();
		await Promise.resolve();
		expect(done).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(40);
		await commit;
		expect(done).toHaveBeenCalledOnce();
		const same = f.options.commitScale!(1.2, controller.signal);
		await vi.advanceTimersByTimeAsync(40);
		await same;
		expect(f.editor.setZoom).toHaveBeenCalledOnce();
		const changed = f.options.commitScale!(1.5, controller.signal);
		const failure = expect(changed).rejects.toMatchObject({
			name: "AbortError",
		});
		f.edit();
		f.events.get("layoutUpdated")!();
		await vi.advanceTimersByTimeAsync(40);
		await failure;
		f.dispose();
	} finally {
		vi.useRealTimers();
	}
});
