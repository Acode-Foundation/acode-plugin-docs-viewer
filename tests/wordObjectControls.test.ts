// @vitest-environment jsdom
import { Schema } from "prosemirror-model";
import { history, undoDepth, undo } from "prosemirror-history";
import {
	EditorState,
	NodeSelection,
	Plugin,
	PluginKey,
} from "prosemirror-state";
import {
	installWordObjects,
	nearestImageCorner,
} from "../src/engines/runtime/wordObjectControls";

const gesture = vi.hoisted(() => ({ handle: undefined as any }));
vi.mock("@use-gesture/vanilla", () => ({
	DragGesture: class {
		constructor(_element: HTMLElement, handle: any) {
			gesture.handle = handle;
		}
		destroy() {}
	},
}));

it("clears selection on outside press without changing content, ignores later multitouch and cleans up", () => {
	vi.useFakeTimers();
	const schema = new Schema({
		nodes: {
			doc: { content: "paragraph+" },
			paragraph: { content: "inline*" },
			text: { group: "inline" },
			image: { inline: true, group: "inline", atom: true },
		},
	});
	const doc = schema.node("doc", null, [
		schema.node("paragraph", null, [schema.node("image"), schema.text("text")]),
	]);
	const key = new PluginKey("CustomSelection");
	let state = EditorState.create({
		plugins: [
			new Plugin({
				key,
				state: {
					init: () => ({ preservedSelection: NodeSelection.create(doc, 1) }),
					apply: (tr, value) => tr.getMeta(key) || value,
				},
			}),
		],
		doc,
		selection: NodeSelection.create(doc, 1),
	});
	const events = new Map<string, () => void>();
	const editor = {
		options: { lastSelection: NodeSelection.create(doc, 1) } as any,
		setOptions(options: any) {
			Object.assign(this.options, options);
		},
		get state() {
			return state;
		},
		dispatch: (tr: typeof state.tr) => {
			state = state.apply(tr);
			events.get("selectionUpdate")?.();
		},
		on: (event: string, fn: () => void) => events.set(event, fn),
		off: (event: string) => events.delete(event),
		posAtCoords: () => null,
		presentationEditor: { onLayoutUpdated: () => vi.fn() },
	};
	const viewport = document.createElement("div");
	viewport.innerHTML =
		'<div class="presentation-editor__pages"><img data-image-metadata="{}" data-pm-start="1"></div>';
	document.body.append(viewport);
	viewport.getBoundingClientRect = () => new DOMRect(0, 0, 400, 600);
	viewport.querySelector("img")!.getBoundingClientRect = () =>
		new DOMRect(40, 60, 120, 80);
	let writable = true;
	const controls = installWordObjects(
		viewport,
		() => editor as any,
		() => writable,
		() => 0,
		vi.fn(),
	);
	const event = (type: string, id = 1) => {
		const event = new Event(type, { bubbles: true, cancelable: true });
		Object.assign(event, { pointerId: id, clientX: 300, clientY: 100 });
		viewport.dispatchEvent(event);
	};
	try {
		controls.refresh();
		vi.advanceTimersByTime(20);
		expect(
			viewport.querySelector<HTMLElement>(".docs-object-controls")?.hidden,
		).toBe(false);
		event("pointerdown");
		expect(state.selection.toJSON().type).toBe("text");
		expect(key.getState(state).preservedSelection).toBeNull();
		expect(editor.options.lastSelection).toBeNull();
		expect(
			viewport.querySelector<HTMLElement>(".docs-object-controls")?.hidden,
		).toBe(true);
		event("pointerdown", 2);
		event("pointerup", 2);
		event("pointerup");
		expect(state.selection.toJSON().type).toBe("text");
		// A collapsed live selection must also clear an obsolete object snapshot.
		editor.options.lastSelection = NodeSelection.create(doc, 1);
		event("pointerdown");
		expect(editor.options.lastSelection).toBeNull();
		event("pointerup");
		writable = false;
		controls.refresh();
		vi.advanceTimersByTime(20);
		expect(
			viewport.querySelector<HTMLElement>(".docs-object-controls")?.hidden,
		).toBe(true);
		event("pointerdown");
		event("pointerup");
		expect(state.selection.toJSON().type).toBe("text");
		expect(state.doc.eq(doc)).toBe(true);
		controls.dispose();
		expect(events.size).toBe(0);
		expect(viewport.querySelector(".docs-object-controls")).toBeNull();
	} finally {
		controls.dispose();
		viewport.remove();
		vi.useRealTimers();
	}
});

it("resolves overlapping corner hit areas to the closest geometric corner", () => {
	const rect = { left: 10, top: 20, width: 20, height: 10 };
	for (const [x, y, corner] of [
		[11, 21, "nw"],
		[29, 21, "ne"],
		[11, 29, "sw"],
		[29, 29, "se"],
	] as const)
		expect(nearestImageCorner(rect, x, y)).toBe(corner);
});

it("keeps the initial grab offset, cancels without edits and settles inline layout before removing the preview", async () => {
	vi.useFakeTimers();
	const schema = new Schema({
		nodes: {
			doc: { content: "paragraph+" },
			paragraph: { content: "inline*" },
			text: { group: "inline" },
			image: {
				inline: true,
				group: "inline",
				atom: true,
				attrs: {
					size: { default: { width: 120, height: 80 } },
					wrap: { default: { type: "Inline" } },
				},
			},
		},
	});
	const doc = schema.node("doc", null, [
		schema.node("paragraph", null, [schema.node("image")]),
	]);
	let state = EditorState.create({
		doc,
		selection: NodeSelection.create(doc, 1),
		plugins: [history()],
	});
	let revision = 0,
		layout = () => {};
	const editor = {
		get state() {
			return state;
		},
		dispatch(tr: typeof state.tr) {
			if (tr.docChanged) revision++;
			state = state.apply(tr);
		},
		commands: {
			updateAttributes(_name: string, attrs: any) {
				editor.dispatch(
					state.tr.setNodeMarkup(1, undefined, {
						...state.doc.nodeAt(1)!.attrs,
						...attrs,
					}),
				);
				return true;
			},
		},
		on() {},
		off() {},
		presentationEditor: {
			onLayoutUpdated(fn: () => void) {
				layout = fn;
				return () => {};
			},
		},
	};
	const viewport = document.createElement("div");
	viewport.innerHTML =
		'<div class="presentation-editor__pages"><img data-image-metadata="{}" data-pm-start="1"></div>';
	document.body.append(viewport);
	const image = viewport.querySelector("img")!;
	viewport.getBoundingClientRect = () => new DOMRect(0, 0, 400, 600);
	image.getBoundingClientRect = () => {
		const { width, height } = state.doc.nodeAt(1)!.attrs.size;
		return new DOMRect(40, 60, width, height);
	};
	const error = vi.fn(),
		controller = installWordObjects(
			viewport,
			() => editor as any,
			() => true,
			() => revision,
			error,
		);
	const controls = viewport.querySelector<HTMLElement>(
		".docs-object-controls",
	)!;
	controls.getBoundingClientRect = () =>
		new DOMRect(
			...([
				controls.style.left,
				controls.style.top,
				controls.style.width,
				controls.style.height,
			].map(parseFloat) as [number, number, number, number]),
		);
	const finishes: (() => void)[] = [],
		cancel = vi.fn();
	controls.animate = vi.fn(() => ({
		finished: new Promise<void>((resolve) => finishes.push(resolve)),
		cancel,
	})) as any;
	const press = () => {
		const event = new MouseEvent("pointerdown", {
			bubbles: true,
			clientX: 47,
			clientY: 56,
		});
		Object.assign(event, { pointerId: 1 });
		controls.querySelector(".docs-object-handle--nw")!.dispatchEvent(event);
	};
	const drag = (options: any) =>
		gesture.handle({
			event: { stopPropagation() {} },
			movement: [0, 0],
			xy: [17, 36],
			cancel: vi.fn(),
			...options,
		});
	try {
		controller.refresh();
		vi.advanceTimersByTime(20);
		press();
		drag({ first: true });
		vi.advanceTimersByTime(20);
		expect(parseFloat(controls.style.left)).toBe(10);
		expect(parseFloat(controls.style.top)).toBe(40);
		expect(parseFloat(controls.style.width)).toBe(150);
		drag({ canceled: true });
		vi.advanceTimersByTime(20);
		expect(state.doc.eq(doc)).toBe(true);
		expect(viewport.querySelector(".docs-object-preview")).toBeNull();
		expect(image.style.visibility).toBe("");
		press();
		drag({ first: true });
		vi.advanceTimersByTime(20);
		drag({ last: true });
		expect(undoDepth(state)).toBe(1);
		expect(state.doc.nodeAt(1)?.attrs.size).toEqual({
			width: 150,
			height: 100,
		});
		layout();
		vi.advanceTimersByTime(20);
		expect(controls.animate).toHaveBeenCalledOnce();
		expect(viewport.querySelector(".docs-object-preview")).not.toBeNull();
		expect(controls.style.left).toBe("40px");
		finishes[0]();
		await Promise.resolve();
		expect(viewport.querySelector(".docs-object-preview")).toBeNull();
		expect(image.style.visibility).toBe("");
		undo(state, (tr) => editor.dispatch(tr));
		expect(state.doc.eq(doc)).toBe(true);
		controller.refresh();
		vi.advanceTimersByTime(20);
		press();
		drag({ first: true });
		vi.advanceTimersByTime(20);
		drag({ last: true });
		layout();
		vi.advanceTimersByTime(20);
		controller.dispose();
		finishes[1]();
		await Promise.resolve();
		expect(viewport.querySelector(".docs-object-controls")).toBeNull();
		expect(error).not.toHaveBeenCalled();
	} finally {
		controller.dispose();
		viewport.remove();
		vi.useRealTimers();
	}
});
