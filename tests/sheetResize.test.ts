// @vitest-environment jsdom
import { installSheetResize } from "../src/office/sheetResize";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
});
function setup(scale = 1) {
	const element = document.createElement("div");
	document.body.append(element);
	const root = element.attachShadow({ mode: "open" });
	root.innerHTML =
		'<div><table><tr><th><span tabindex="0" data-sheet-resize="column" data-index="2"></span></th></tr></table></div>';
	const viewport = root.firstElementChild as HTMLElement;
	Object.defineProperties(viewport, {
		clientWidth: { value: 300 },
		clientHeight: { value: 500 },
	});
	const handle = root.querySelector("span")!;
	vi.spyOn(handle.parentElement!, "getBoundingClientRect").mockReturnValue(
		new DOMRect(0, 0, 100 * scale, 34 * scale),
	);
	let available = true,
		revision = {};
	const preview = vi.fn(),
		commit = vi.fn();
	const dispose = installSheetResize({
		viewport,
		available: () => available,
		revision: () => revision,
		scale: () => scale,
		preview,
		commit,
	});
	const touch = (type: string, x = 100, y = 20, count = 1) => {
		const event = new Event(type, {
			bubbles: true,
			composed: true,
			cancelable: true,
		});
		Object.assign(event, {
			touches:
				type === "touchend"
					? []
					: Array.from({ length: count }, () => ({ clientX: x, clientY: y })),
			changedTouches: [{ clientX: x, clientY: y }],
		});
		handle.dispatchEvent(event);
		return event;
	};
	const pointer = (type: string, x = 100) => {
		const event = new MouseEvent(type, {
			bubbles: true,
			composed: true,
			cancelable: true,
			clientX: x,
			clientY: 20,
			button: 0,
		});
		Object.assign(event, { pointerType: "mouse", pointerId: 1 });
		handle.dispatchEvent(event);
	};
	const key = (type: string, key: string, shiftKey = false) =>
		handle.dispatchEvent(
			new KeyboardEvent(type, {
				key,
				shiftKey,
				bubbles: true,
				composed: true,
				cancelable: true,
			}),
		);
	return {
		viewport,
		root,
		handle,
		touch,
		pointer,
		key,
		preview,
		commit,
		dispose,
		unavailable: () => {
			available = false;
		},
		stale: () => {
			revision = {};
		},
	};
}

it("arms on touch, scales the drag from its grab point and commits only on release", () => {
	const v = setup(0.5);
	expect(v.touch("touchstart").defaultPrevented).toBe(true);
	vi.advanceTimersByTime(20);
	expect(v.preview).toHaveBeenLastCalledWith({
		axis: "column",
		index: 2,
		size: 100,
	});
	expect(v.touch("touchmove", 120).defaultPrevented).toBe(true);
	vi.advanceTimersByTime(20);
	expect(v.preview).toHaveBeenLastCalledWith({
		axis: "column",
		index: 2,
		size: 140,
	});
	expect(v.commit).not.toHaveBeenCalled();
	// Native touch releases its implicit pointer capture before touchend.
	v.handle.dispatchEvent(
		new Event("lostpointercapture", { bubbles: true, composed: true }),
	);
	v.touch("touchend", 120);
	expect(v.commit).toHaveBeenCalledExactlyOnceWith({
		axis: "column",
		index: 2,
		size: 140,
	});
	expect(v.preview).toHaveBeenLastCalledWith();
	v.dispose();
	expect(vi.getTimerCount()).toBe(0);
});

it("cancels active drags when their owner becomes invalid", () => {
	for (const cause of [
		"multitouch",
		"cancel",
		"busy",
		"revision",
		"dispose",
	] as const) {
		const v = setup();
		v.touch("touchstart");
		if (cause !== "multitouch") {
			vi.advanceTimersByTime(520);
			v.touch("touchmove", 130);
		}
		if (cause === "multitouch") v.touch("touchstart", 100, 20, 2);
		if (cause === "cancel") v.touch("touchcancel");
		if (cause === "busy") v.unavailable();
		if (cause === "revision") v.stale();
		if (cause === "dispose") v.dispose();
		vi.advanceTimersByTime(600);
		v.touch("touchend", 130);
		expect(v.commit, cause).not.toHaveBeenCalled();
		expect(v.viewport.dataset.docsResizing).toBeUndefined();
		v.dispose();
		expect(vi.getTimerCount(), cause).toBe(0);
	}
});

it("supports mouse and keyboard resizing, limits, Escape and no-op holds", () => {
	const v = setup();
	v.pointer("pointerdown");
	v.pointer("pointermove", 140);
	v.pointer("pointerup", 140);
	expect(v.commit).toHaveBeenLastCalledWith({
		axis: "column",
		index: 2,
		size: 140,
	});
	v.commit.mockClear();
	v.handle.dataset.sheetResize = "row";
	v.key("keydown", "ArrowDown", true);
	v.key("keydown", "ArrowDown", true);
	expect(v.commit).not.toHaveBeenCalled();
	v.key("keyup", "ArrowDown");
	expect(v.commit).toHaveBeenCalledExactlyOnceWith({
		axis: "row",
		index: 2,
		size: 54,
	});
	v.commit.mockClear();
	v.key("keydown", "ArrowUp");
	v.key("keydown", "Escape");
	v.key("keyup", "ArrowUp");
	v.touch("touchstart");
	vi.advanceTimersByTime(600);
	v.touch("touchend");
	expect(v.commit).not.toHaveBeenCalled();
	v.touch("touchstart");
	vi.advanceTimersByTime(520);
	v.touch("touchend", 100, 2000);
	expect(v.commit).toHaveBeenLastCalledWith({
		axis: "row",
		index: 2,
		size: 546,
	});
	v.dispose();
});
