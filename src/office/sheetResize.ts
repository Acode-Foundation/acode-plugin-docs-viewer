import { dimensionLimits, type DimensionAxis } from "./sheetDimensions";

export interface SheetResize {
	axis: DimensionAxis;
	index: number;
	size: number;
}
interface Options {
	viewport: HTMLElement;
	available(): boolean;
	revision(): unknown;
	scale(): number;
	preview(value?: SheetResize): void;
	commit(value: SheetResize): void;
}

/** Touch scrolling stays native until a stationary hold explicitly starts resizing. */
export function installSheetResize(options: Options) {
	const { viewport } = options;
	const win = viewport.ownerDocument.defaultView!;
	let gesture:
		| (SheetResize & {
				handle: HTMLElement;
				revision: unknown;
				start: number;
				x: number;
				y: number;
				scale: number;
				kind: "touch" | "pointer" | "keyboard";
				pointer?: number;
				active: boolean;
				painted?: number;
		  })
		| undefined;
	let timer = 0,
		frame = 0,
		suppressClick = 0;
	function finish(commit = false) {
		const value = gesture;
		const current = valid();
		gesture = undefined;
		win.clearTimeout(timer);
		win.cancelAnimationFrame(frame);
		timer = frame = 0;
		delete viewport.dataset.docsResizing;
		if (!value) return;
		if (
			value.pointer !== undefined &&
			viewport.hasPointerCapture?.(value.pointer)
		)
			viewport.releasePointerCapture(value.pointer);
		if (value.active) {
			suppressClick = win.performance.now() + 400;
			options.preview();
			if (commit && current && Math.abs(value.size - value.start) >= 0.5)
				options.commit({
					axis: value.axis,
					index: value.index,
					size: value.size,
				});
		}
	}
	function valid() {
		return (
			gesture &&
			options.available() &&
			options.revision() === gesture.revision &&
			gesture.handle.isConnected &&
			viewport.clientWidth > 0 &&
			viewport.clientHeight > 0
		);
	}
	function paint() {
		frame = 0;
		if (!valid()) return finish();
		if (gesture!.active && gesture!.painted !== gesture!.size) {
			gesture!.painted = gesture!.size;
			options.preview({
				axis: gesture!.axis,
				index: gesture!.index,
				size: gesture!.size,
			});
		}
		// Scoped to an active gesture; catches tab/busy changes without host subscriptions.
		frame = win.requestAnimationFrame(paint);
	}
	function activate() {
		if (!valid()) return finish();
		gesture!.active = true;
		viewport.dataset.docsResizing = "true";
		if (gesture!.pointer !== undefined)
			viewport.setPointerCapture?.(gesture!.pointer);
		if (!frame) frame = win.requestAnimationFrame(paint);
	}
	function start(
		target: EventTarget | null,
		x: number,
		y: number,
		kind: NonNullable<typeof gesture>["kind"],
		pointer?: number,
	) {
		const handle =
			target instanceof Element
				? target.closest<HTMLElement>("[data-sheet-resize]")
				: null;
		if (
			!handle ||
			!viewport.contains(handle) ||
			handle.getAttribute("aria-disabled") === "true" ||
			!options.available()
		)
			return;
		finish();
		const axis = handle.dataset.sheetResize as DimensionAxis;
		const box = handle.parentElement!.getBoundingClientRect();
		const scale = options.scale();
		const size = (axis === "column" ? box.width : box.height) / scale;
		if (
			!Number.isFinite(size) ||
			size <= 0 ||
			!Number.isFinite(scale) ||
			scale <= 0
		)
			return;
		gesture = {
			axis,
			index: Number(handle.dataset.index),
			size,
			start: size,
			x,
			y,
			scale,
			handle,
			revision: options.revision(),
			kind,
			pointer,
			active: false,
		};
		activate();
	}
	function change(x: number, y: number) {
		if (!valid()) return finish();
		const g = gesture!;
		if (!g.active) {
			if (Math.hypot(x - g.x, y - g.y) > 10) finish();
			return;
		}
		const delta = (g.axis === "column" ? x - g.x : y - g.y) / g.scale;
		const { min, max } = dimensionLimits[g.axis];
		g.size =
			Math.abs(delta) < 0.5
				? g.start
				: Math.round(Math.max(min, Math.min(max, g.start + delta)));
	}
	const pointerDown = (e: PointerEvent) => {
		if (gesture) finish();
		if (e.pointerType === "touch" || e.button !== 0) return;
		start(e.composedPath()[0], e.clientX, e.clientY, "pointer", e.pointerId);
		if (gesture) e.preventDefault();
	};
	const pointerMove = (e: PointerEvent) => {
		if (gesture?.kind !== "pointer" || gesture.pointer !== e.pointerId) return;
		e.preventDefault();
		change(e.clientX, e.clientY);
	};
	const pointerUp = (e: PointerEvent) => {
		if (gesture?.kind !== "pointer" || gesture.pointer !== e.pointerId) return;
		change(e.clientX, e.clientY);
		finish(true);
	};
	const touchStart = (e: TouchEvent) => {
		if (e.touches.length !== 1) return finish();
		const point = e.touches[0];
		start(e.composedPath()[0], point.clientX, point.clientY, "touch");
		if (gesture?.active && e.cancelable) e.preventDefault();
	};
	const touchMove = (e: TouchEvent) => {
		if (gesture?.kind !== "touch") return;
		if (e.touches.length !== 1) return finish();
		if (gesture.active && e.cancelable) e.preventDefault();
		change(e.touches[0].clientX, e.touches[0].clientY);
	};
	const touchEnd = (e: TouchEvent) => {
		if (gesture?.kind !== "touch") return;
		if (e.touches.length) return finish();
		const point = e.changedTouches[0];
		if (point) change(point.clientX, point.clientY);
		finish(true);
	};
	const keyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape" && gesture) {
			e.preventDefault();
			e.stopPropagation();
			return finish();
		}
		const target = e.composedPath()[0];
		const handle =
			target instanceof Element
				? target.closest<HTMLElement>("[data-sheet-resize]")
				: null;
		if (!handle || !viewport.contains(handle)) return;
		const axis = handle.dataset.sheetResize;
		const decrease = axis === "column" ? "ArrowLeft" : "ArrowUp";
		const increase = axis === "column" ? "ArrowRight" : "ArrowDown";
		if (e.key !== decrease && e.key !== increase) return;
		e.preventDefault();
		e.stopPropagation();
		if (!gesture) start(handle, 0, 0, "keyboard");
		if (!valid() || gesture!.kind !== "keyboard") return finish();
		const g = gesture!,
			{ min, max } = dimensionLimits[g.axis];
		g.size = Math.max(
			min,
			Math.min(
				max,
				g.size + (e.key === increase ? 1 : -1) * (e.shiftKey ? 10 : 1),
			),
		);
	};
	const keyUp = (e: KeyboardEvent) => {
		if (gesture?.kind === "keyboard" && e.key.startsWith("Arrow")) {
			e.preventDefault();
			e.stopPropagation();
			finish(true);
		}
	};
	const cancel = () => finish();
	const lostCapture = () => {
		if (gesture?.kind === "pointer") finish();
	};
	const scroll = () => {
		if (!gesture?.active) finish();
	};
	const context = (e: Event) => {
		if (e.target instanceof Element && e.target.closest("[data-sheet-resize]"))
			e.preventDefault();
	};
	const click = (e: MouseEvent) => {
		if (win.performance.now() < suppressClick) {
			e.preventDefault();
			e.stopImmediatePropagation();
		}
	};
	const listeners: [
		EventTarget,
		string,
		EventListener,
		AddEventListenerOptions?,
	][] = [
		[win, "pointerdown", pointerDown as EventListener, { capture: true }],
		[win, "pointermove", pointerMove as EventListener],
		[win, "pointerup", pointerUp as EventListener],
		[win, "pointercancel", cancel],
		[viewport, "lostpointercapture", lostCapture],
		[win, "touchcancel", cancel],
		[
			win,
			"touchstart",
			touchStart as EventListener,
			{ capture: true, passive: false },
		],
		[
			win,
			"touchmove",
			touchMove as EventListener,
			{ capture: true, passive: false },
		],
		[win, "touchend", touchEnd as EventListener],
		[viewport, "scroll", scroll, { passive: true }],
		[win, "wheel", cancel, { capture: true, passive: true }],
		[win, "blur", cancel],
		[win.document, "visibilitychange", cancel],
		[viewport, "focusout", cancel],
		[viewport, "contextmenu", context],
		[viewport, "click", click as EventListener, { capture: true }],
		[win, "keydown", keyDown as EventListener, { capture: true }],
		[win, "keyup", keyUp as EventListener, { capture: true }],
	];
	for (const [target, type, listener, options] of listeners)
		target.addEventListener(type, listener, options);
	return () => {
		finish();
		for (const [target, type, listener, options] of listeners)
			target.removeEventListener(type, listener, options);
	};
}
