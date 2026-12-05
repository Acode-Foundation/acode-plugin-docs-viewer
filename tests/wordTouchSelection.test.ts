// @vitest-environment jsdom
import { Schema } from "prosemirror-model";
import { AllSelection, EditorState, TextSelection } from "prosemirror-state";
import { installWordTouchSelection } from "../src/engines/runtime/wordTouchSelection";
function fixture(ownsPoint?: (event: MouseEvent | PointerEvent) => boolean) {
	vi.useFakeTimers();
	let resized = () => {};
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(fn: () => void) {
				resized = fn;
			}
			observe() {}
			disconnect() {}
		},
	);
	const viewport = document.createElement("div");
	document.body.append(viewport);
	const schema = new Schema({
		nodes: {
			doc: { content: "paragraph" },
			paragraph: { content: "text*" },
			text: {},
		},
	});
	const doc = schema.node("doc", null, [
		schema.node("paragraph", null, schema.text("First second word")),
	]);
	let state = EditorState.create({ doc });
	const listeners = new Map<string, () => void>();
	const editor = {
		get state() {
			return state;
		},
		focus: vi.fn(),
		dispatch: (tr: any) => editor.view.dispatch(tr),
		view: {
			dispatch: vi.fn((tr) => {
				state = state.apply(tr);
				listeners.get("selectionUpdate")?.();
			}),
		},
		posAtCoords: vi.fn(({ left }) => ({ pos: Math.round(left / 8) })),
		coordsAtPos: (
			pos: number,
		): { left: number; top: number; bottom: number } | null => ({
			left: pos * 8,
			top: 10,
			bottom: 30,
		}),
		on: (name: string, fn: () => void) => listeners.set(name, fn),
		off: vi.fn(),
		presentationEditor: {
			on: (name: string, fn: () => void) => listeners.set(name, fn),
			off: vi.fn(),
			onLayoutUpdated: () => vi.fn(),
			getSelectionRects: () => [{ left: 8, right: 144, top: 10, bottom: 30 }],
		},
	};
	vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({
		top: 0,
		bottom: 300,
		height: 300,
	} as DOMRect);
	const menu = vi.fn();
	const controller = installWordTouchSelection(
		viewport,
		() => editor as any,
		menu,
		ownsPoint,
	);
	const pointer = (target: HTMLElement, type: string, values = {}) => {
		const e = new Event(type, { bubbles: true, cancelable: true });
		Object.assign(e, {
			pointerId: 1,
			pointerType: "touch",
			clientX: 64,
			clientY: 20,
			...values,
		});
		target.dispatchEvent(e);
		return e;
	};
	return {
		viewport,
		editor,
		menu,
		controller,
		pointer,
		resized: () => resized(),
		surfaceChanged: () => listeners.get("activeSurfaceChange")?.(),
	};
}
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});
it("keeps touch word selection and menu stable without focusing the editing DOM", async () => {
	const f = fixture();
	expect(f.pointer(f.viewport, "pointerdown").defaultPrevented).toBe(false);
	await vi.advanceTimersByTimeAsync(500);
	expect(f.editor.state.selection.toJSON()).toEqual({
		type: "text",
		anchor: 7,
		head: 13,
	});
	expect(f.pointer(f.viewport, "pointerup").defaultPrevented).toBe(true);
	expect(f.menu).toHaveBeenCalledOnce();
	expect(document.activeElement).toBe(f.viewport);
	const compatibilityMouse = new MouseEvent("mousedown", {
		bubbles: true,
		cancelable: true,
	});
	Object.defineProperty(compatibilityMouse, "sourceCapabilities", {
		value: { firesTouchEvents: true },
	});
	f.viewport.dispatchEvent(compatibilityMouse);
	expect(compatibilityMouse.defaultPrevented).toBe(true);
	const mouse = new MouseEvent("mousedown", {
		bubbles: true,
		cancelable: true,
	});
	f.viewport.dispatchEvent(mouse);
	expect(mouse.defaultPrevented).toBe(false);
	await vi.advanceTimersByTimeAsync(20);
	const handles = [
		...document.querySelectorAll<HTMLButtonElement>(".docs-selection-handle"),
	];
	expect(handles.every((h) => !h.hidden)).toBe(true);
	expect(parseFloat(handles[0].style.top)).toBeGreaterThan(30);
	f.controller.dispose();
	expect(document.querySelector(".docs-selection-handle")).toBeNull();
});
it("leaves scrolling and pinch alone, coalesces handle movement and cancels work on disposal", async () => {
	const f = fixture();
	f.pointer(f.viewport, "pointerdown");
	f.pointer(f.viewport, "pointermove", { clientX: 40 });
	await vi.advanceTimersByTimeAsync(600);
	f.pointer(f.viewport, "pointerup");
	expect(f.menu).not.toHaveBeenCalled();
	f.pointer(f.viewport, "pointerdown");
	f.pointer(f.viewport, "pointerdown", { pointerId: 2 });
	await vi.advanceTimersByTimeAsync(600);
	f.pointer(f.viewport, "pointerup");
	f.pointer(f.viewport, "pointerup", { pointerId: 2 });
	expect(f.menu).not.toHaveBeenCalled();
	f.viewport.dispatchEvent(
		new MouseEvent("dblclick", {
			bubbles: true,
			cancelable: true,
			clientX: 64,
			clientY: 20,
		}),
	);
	await vi.advanceTimersByTimeAsync(20);
	expect(f.menu).toHaveBeenCalledOnce();
	const handle = document.querySelectorAll<HTMLButtonElement>(
		".docs-selection-handle",
	)[1];
	handle.setPointerCapture = vi.fn();
	handle.releasePointerCapture = vi.fn();
	f.pointer(handle, "pointerdown", { clientX: 104, clientY: 52 });
	const before = f.editor.view.dispatch.mock.calls.length;
	f.pointer(handle, "pointermove", { clientX: 112, clientY: 52 });
	f.pointer(handle, "pointermove", { clientX: 128, clientY: 52 });
	await vi.advanceTimersByTimeAsync(20);
	expect(f.editor.view.dispatch.mock.calls.length - before).toBe(1);
	expect(f.editor.state.selection.to).toBe(16);
	f.pointer(handle, "pointermove", { clientX: 136, clientY: 52 });
	f.controller.dispose();
	await vi.advanceTimersByTimeAsync(20);
	expect(f.editor.state.selection.to).toBe(16);
});

it("keeps Select All visible when the document end has no caret geometry", async () => {
	const f = fixture();
	const state = f.editor.state;
	f.editor.coordsAtPos = (pos) =>
		pos === state.doc.content.size ? null : { left: 8, top: 10, bottom: 30 };
	f.editor.view.dispatch(state.tr.setSelection(new AllSelection(state.doc)));
	f.controller.showMenu();
	await vi.advanceTimersByTimeAsync(20);
	expect(f.menu).toHaveBeenCalledWith({ x: 144, y: 42 });
	expect(
		[
			...document.querySelectorAll<HTMLButtonElement>(".docs-selection-handle"),
		].every((h) => !h.hidden),
	).toBe(true);
	expect(document.body.hasAttribute("data-editor-ui-surface")).toBe(true);
	f.controller.dispose();
	expect(document.body.hasAttribute("data-editor-ui-surface")).toBe(false);
});

it("resumes long press after pinch consumes pointer releases", async () => {
	const f = fixture();
	const consume = (event: Event) => event.stopImmediatePropagation();
	document.addEventListener("pointerup", consume, true);
	try {
		f.pointer(f.viewport, "pointerdown");
		f.pointer(f.viewport, "pointerdown", { pointerId: 2 });
		f.pointer(f.viewport, "pointerup");
		f.pointer(f.viewport, "pointerup", { pointerId: 2 });
		f.viewport.dispatchEvent(new TouchEvent("touchend", { touches: [] }));
	} finally {
		document.removeEventListener("pointerup", consume, true);
	}
	await vi.advanceTimersByTimeAsync(600);
	expect(f.menu).not.toHaveBeenCalled();
	f.pointer(f.viewport, "pointerdown", { pointerId: 3 });
	await vi.advanceTimersByTimeAsync(500);
	f.pointer(f.viewport, "pointerup", { pointerId: 3 });
	expect(f.menu).toHaveBeenCalledOnce();
	expect(f.editor.state.selection.toJSON()).toEqual({
		type: "text",
		anchor: 7,
		head: 13,
	});
	f.controller.dispose();
});

it("lets inactive header gestures reach the engine before enabling normal word selection inside it", async () => {
	let activeHeader = false;
	const f = fixture(() => activeHeader);
	const engine = vi.fn();
	f.viewport.addEventListener("dblclick", engine);
	const doubleTap = () =>
		f.viewport.dispatchEvent(
			new MouseEvent("dblclick", {
				bubbles: true,
				cancelable: true,
				clientX: 64,
				clientY: 20,
			}),
		);
	f.pointer(f.viewport, "pointerdown");
	await vi.advanceTimersByTimeAsync(600);
	f.pointer(f.viewport, "pointerup");
	doubleTap();
	expect(engine).toHaveBeenCalledOnce();
	expect(f.editor.view.dispatch).not.toHaveBeenCalled();
	activeHeader = true;
	doubleTap();
	expect(f.editor.state.selection.empty).toBe(false);
	expect(f.menu).toHaveBeenCalledOnce();
	f.controller.dispose();
});

it("defers caret focus until a confirmed tap and leaves native sliding to the browser", async () => {
	const f = fixture();
	const engineDown = vi.fn();
	f.viewport.addEventListener("pointerdown", engineDown);
	const before = f.editor.state.selection.toJSON();
	expect(f.pointer(f.viewport, "pointerdown").defaultPrevented).toBe(false);
	expect(engineDown).not.toHaveBeenCalled();
	expect(f.editor.focus).not.toHaveBeenCalled();
	expect(f.editor.state.selection.toJSON()).toEqual(before);
	f.pointer(f.viewport, "pointerup");
	expect(f.editor.focus).toHaveBeenCalledOnce();
	expect(f.editor.state.selection.head).toBe(8);
	f.editor.focus.mockClear();
	const caret = f.editor.state.selection.toJSON();
	f.pointer(f.viewport, "pointerdown");
	expect(
		f.pointer(f.viewport, "pointermove", { clientY: 90 }).defaultPrevented,
	).toBe(false);
	await vi.advanceTimersByTimeAsync(600);
	f.pointer(f.viewport, "pointerup", { clientY: 90 });
	expect(f.editor.focus).not.toHaveBeenCalled();
	expect(f.editor.state.selection.toJSON()).toEqual(caret);
	expect(f.menu).not.toHaveBeenCalled();
	f.controller.dispose();
});

it("cancels delayed taps and holds after scroll, surface changes, blur, hiding, multitouch and pointer cancellation", async () => {
	const f = fixture();
	for (const cancel of [
		() => {
			f.viewport.scrollTop += 10;
			f.viewport.dispatchEvent(new Event("scroll"));
		},
		() => f.surfaceChanged(),
		() => window.dispatchEvent(new Event("blur")),
		() => {
			vi.mocked(f.viewport.getBoundingClientRect).mockReturnValueOnce({
				height: 0,
			} as DOMRect);
			f.resized();
		},
		() => f.pointer(f.viewport, "pointerdown", { pointerId: 2 }),
		() => f.pointer(f.viewport, "pointercancel"),
	]) {
		f.pointer(f.viewport, "pointerdown");
		cancel();
		await vi.advanceTimersByTimeAsync(600);
		f.pointer(f.viewport, "pointerup");
		f.pointer(f.viewport, "pointerup", { pointerId: 2 });
	}
	expect(f.editor.focus).not.toHaveBeenCalled();
	expect(f.editor.view.dispatch).not.toHaveBeenCalled();
	expect(f.menu).not.toHaveBeenCalled();
	f.controller.dispose();
});
