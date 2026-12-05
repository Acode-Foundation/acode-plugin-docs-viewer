// @vitest-environment jsdom
import { installPinchZoom } from "../src/viewport/pinch";

function fixture() {
	const viewport = document.createElement("div"),
		surface = document.createElement("div");
	viewport.append(surface);
	document.body.append(viewport);
	let scale = 1;
	vi.spyOn(surface, "getBoundingClientRect").mockImplementation(
		() =>
			({
				left: -viewport.scrollLeft,
				top: -viewport.scrollTop,
			}) as DOMRect,
	);
	const setScale = vi.fn((value: number) => {
		scale = value;
	});
	const dispose = installPinchZoom({
		viewport,
		surface: () => surface,
		getScale: () => scale,
		setScale,
	});
	function touch(type: string, points: [number, number][]) {
		const touches = points.map(([clientX, clientY], identifier) => ({
			identifier,
			clientX,
			clientY,
			pageX: clientX,
			pageY: clientY,
			screenX: clientX,
			screenY: clientY,
			radiusX: 1,
			radiusY: 1,
			rotationAngle: 0,
			force: 1,
			target: surface,
		}));
		const event = new TouchEvent(type, {
			bubbles: true,
			cancelable: true,
			touches: touches as Touch[],
			targetTouches: touches as Touch[],
			changedTouches: touches as Touch[],
		});
		surface.dispatchEvent(event);
		return event;
	}
	return { viewport, surface, touch, setScale, dispose, scale: () => scale };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
});

it("leaves single-finger input native, anchors pinch zoom, and pans with the pinch center", async () => {
	const f = fixture();
	expect(f.touch("touchstart", [[100, 100]]).defaultPrevented).toBe(false);
	expect(f.touch("touchmove", [[100, 120]]).defaultPrevented).toBe(false);
	f.touch("touchend", []);
	f.touch("touchstart", [
		[100, 100],
		[200, 100],
	]);
	expect(
		f.touch("touchmove", [
			[50, 80],
			[250, 80],
		]).defaultPrevented,
	).toBe(true);
	await vi.advanceTimersByTimeAsync(20);
	expect(f.scale()).toBe(2);
	const drag = new Event("pointermove", { bubbles: true, cancelable: true });
	Object.defineProperty(drag, "pointerType", { value: "touch" });
	f.surface.dispatchEvent(drag);
	expect(drag.defaultPrevented).toBe(true);
	expect(f.viewport.scrollLeft).toBeCloseTo(150);
	expect(f.viewport.scrollTop).toBeCloseTo(120);
	f.touch("touchmove", [
		[30, 60],
		[230, 60],
	]);
	await vi.advanceTimersByTimeAsync(20);
	expect(f.viewport.scrollLeft).toBeCloseTo(170);
	expect(f.viewport.scrollTop).toBeCloseTo(140);
	f.dispose();
});

it("clamps zoom, suppresses the gesture's click, and resumes normal taps after cancellation", async () => {
	const f = fixture();
	f.touch("touchstart", [
		[100, 100],
		[200, 100],
	]);
	f.touch("touchmove", [
		[-300, 100],
		[600, 100],
	]);
	f.touch("touchcancel", []);
	await vi.advanceTimersByTimeAsync(20);
	expect(f.scale()).toBe(3);
	expect(f.viewport.dataset.docsPinching).toBe("false");
	const click = new MouseEvent("click", {
		detail: 1,
		bubbles: true,
		cancelable: true,
	});
	f.surface.dispatchEvent(click);
	expect(click.defaultPrevented).toBe(true);
	await vi.advanceTimersByTimeAsync(500);
	const next = new MouseEvent("click", {
		detail: 1,
		bubbles: true,
		cancelable: true,
	});
	f.surface.dispatchEvent(next);
	expect(next.defaultPrevented).toBe(false);
	f.dispose();
});

it("coalesces rapid input and cancels queued work and listeners when a tab closes", async () => {
	const f = fixture();
	f.touch("touchstart", [
		[100, 100],
		[200, 100],
	]);
	for (let x = 210; x <= 300; x += 10)
		f.touch("touchmove", [
			[100, 100],
			[x, 100],
		]);
	await vi.advanceTimersByTimeAsync(20);
	expect(f.setScale).toHaveBeenCalledTimes(1);
	f.touch("touchmove", [
		[100, 100],
		[350, 100],
	]);
	f.dispose();
	await vi.advanceTimersByTimeAsync(20);
	f.touch("touchmove", [
		[100, 100],
		[400, 100],
	]);
	expect(f.setScale).toHaveBeenCalledTimes(1);
	expect(f.viewport.dataset.docsPinching).toBeUndefined();
});

it("does not block a later touch drag after trackpad zoom finishes", async () => {
	const f = fixture();
	f.surface.dispatchEvent(
		new WheelEvent("wheel", {
			ctrlKey: true,
			deltaY: -50,
			clientX: 150,
			clientY: 100,
			bubbles: true,
			cancelable: true,
		}),
	);
	await vi.advanceTimersByTimeAsync(200);
	expect(f.scale()).toBeGreaterThan(1);
	const drag = new Event("pointermove", { bubbles: true, cancelable: true });
	Object.defineProperty(drag, "pointerType", { value: "touch" });
	f.surface.dispatchEvent(drag);
	expect(drag.defaultPrevented).toBe(false);
	f.dispose();
});

it("does not commit or scroll after closing a tab during asynchronous layout", async () => {
	const viewport = document.createElement("div");
	document.body.append(viewport);
	let finish!: () => void;
	const layout = new Promise<void>((resolve) => {
		finish = resolve;
	});
	const commitScale = vi.fn();
	const dispose = installPinchZoom({
		viewport,
		surface: () => viewport,
		getScale: () => 1,
		setScale: () => layout,
		commitScale,
	});
	viewport.dispatchEvent(
		new WheelEvent("wheel", {
			ctrlKey: true,
			deltaY: -50,
			clientX: 150,
			clientY: 100,
			bubbles: true,
			cancelable: true,
		}),
	);
	await vi.advanceTimersByTimeAsync(200);
	dispose();
	finish();
	await Promise.resolve();
	expect(commitScale).not.toHaveBeenCalled();
	expect(viewport.scrollLeft).toBe(0);
	expect(viewport.scrollTop).toBe(0);
});

it("commits engine layout and restores captured input after navigation, but leaves a single touch alone", async () => {
	const viewport = document.createElement("div");
	document.body.append(viewport);
	const commitScale = vi.fn(),
		restore = vi.fn(),
		captureInput = vi.fn(() => restore);
	const dispose = installPinchZoom({
		viewport,
		surface: () => viewport,
		getScale: () => 1,
		setScale: () => {},
		commitScale,
		captureInput,
	});
	function pointer(type: string) {
		const event = new Event(type, { bubbles: true });
		Object.assign(event, { pointerType: "touch", pointerId: 1 });
		viewport.dispatchEvent(event);
	}
	function touch(type: string, distance: number) {
		const touches = distance
			? [0, distance].map((clientX, identifier) => ({
					identifier,
					target: viewport,
					clientX,
					clientY: 100,
				}))
			: [];
		viewport.dispatchEvent(
			new TouchEvent(type, {
				bubbles: true,
				cancelable: true,
				touches: touches as unknown as Touch[],
				targetTouches: touches as unknown as Touch[],
			}),
		);
	}
	pointer("pointerdown");
	pointer("pointerup");
	expect(captureInput).toHaveBeenCalledOnce();
	expect(restore).not.toHaveBeenCalled();
	pointer("pointerdown");
	touch("touchstart", 100);
	touch("touchmove", 150);
	await vi.advanceTimersByTimeAsync(20);
	expect(commitScale).not.toHaveBeenCalled();
	pointer("pointerup"); // Consumed while the pinch still owns selection.
	touch("touchend", 0);
	await vi.advanceTimersByTimeAsync(20);
	expect(commitScale).toHaveBeenCalledExactlyOnceWith(
		1.5,
		expect.any(AbortSignal),
	);
	expect(restore).toHaveBeenCalledTimes(2);
	pointer("pointerdown");
	expect(captureInput).toHaveBeenCalledTimes(3);
	pointer("pointerup");
	dispose();
});

it("keeps selection interception through asynchronous release layout and paints before correcting the anchor", async () => {
	const viewport = document.createElement("div");
	document.body.append(viewport);
	let finish!: () => void;
	const order: string[] = [];
	const dispose = installPinchZoom({
		viewport,
		surface: () => viewport,
		getScale: () => 1,
		setScale: () => {},
		commitScale: () =>
			new Promise<void>((r) => {
				order.push("layout");
				finish = r;
			}),
		afterCommit: async () => {
			order.push("paint");
			expect(viewport.dataset.docsPinching).toBe("true");
		},
	});
	const touch = (type: string, count: number) =>
		viewport.dispatchEvent(
			new TouchEvent(type, {
				bubbles: true,
				cancelable: true,
				touches: Array.from({ length: count }, (_, identifier) => ({
					identifier,
					target: viewport,
					clientX: identifier * 100,
					clientY: 100,
				})) as unknown as Touch[],
			}),
		);
	touch("touchstart", 2);
	touch("touchend", 0);
	await vi.advanceTimersByTimeAsync(20);
	expect(viewport.dataset.docsPinching).toBe("true");
	const up = new Event("pointerup", { bubbles: true, cancelable: true });
	Object.assign(up, { pointerType: "touch" });
	viewport.dispatchEvent(up);
	expect(up.defaultPrevented).toBe(true);
	finish();
	await vi.advanceTimersByTimeAsync(20);
	expect(order).toEqual(["layout", "paint"]);
	expect(viewport.dataset.docsPinching).toBe("false");
	dispose();
});
