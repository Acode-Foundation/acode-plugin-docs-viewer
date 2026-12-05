import { PinchGesture } from "@use-gesture/vanilla";

export interface PinchViewport {
	viewport: HTMLElement;
	surface(): HTMLElement | null;
	getScale(): number;
	setScale(scale: number): void | Promise<void>;
	/** Expensive renderer work runs once after the live gesture, outside its frames. */
	commitScale?(scale: number, signal: AbortSignal): void | Promise<void>;
	/** Paint selection restored after the engine's committed layout. */
	afterCommit?(signal: AbortSignal): void | Promise<void>;
	onError?(error: unknown): void;
	/** Capture before the first touch can move an editor caret; restore for navigation. */
	captureInput?(): () => void;
	min?: number;
	max?: number;
}

/** Document-local zoom. Native one-finger scrolling and text selection stay intact. */
export function installPinchZoom(options: PinchViewport) {
	const { viewport } = options;
	const win = viewport.ownerDocument.defaultView!;
	let closed = false,
		frame = 0,
		applying = false,
		suppressClickUntil = 0;
	let anchor: { x: number; y: number } | undefined;
	let pinching = false;
	let touchCount = 0,
		commitComplete = false;
	const release = () => {
		if (!commitComplete || touchCount) return;
		pinching = false;
		viewport.dataset.docsPinching = "false";
	};
	let generation = 0;
	let controller = new AbortController();
	let restoreInput: (() => void) | undefined;
	const touches = new Set<number>();
	const trackPointer = (event: PointerEvent) => {
		if (event.pointerType !== "touch") return;
		if (event.type === "pointerdown") {
			if (!touches.size && !pinching) restoreInput = options.captureInput?.();
			touches.add(event.pointerId);
		} else touches.delete(event.pointerId);
	};
	let pending:
		| {
				scale: number;
				origin: [number, number];
				finished: boolean;
				generation: number;
		  }
		| undefined;
	const touchAction = viewport.style.touchAction;
	viewport.style.touchAction = "pan-x pan-y";
	const blockSelectionDrag = (event: PointerEvent) => {
		if (pinching && event.pointerType === "touch") {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	};
	const finishTouches = (event: TouchEvent) => {
		touchCount = event.touches.length;
		if (!touchCount) touches.clear();
		release();
	};
	for (const type of ["pointerdown", "pointerup", "pointercancel"])
		viewport.addEventListener(type, trackPointer as EventListener, true);
	viewport.addEventListener("pointermove", blockSelectionDrag, true);
	viewport.addEventListener("pointerup", blockSelectionDrag, true);
	viewport.addEventListener("touchend", finishTouches, true);
	viewport.addEventListener("touchcancel", finishTouches, true);
	async function apply() {
		frame = 0;
		if (closed || applying || !pending || !anchor) return;
		const update = pending,
			point = anchor;
		pending = undefined;
		applying = true;
		try {
			await options.setScale(update.scale);
			if (closed || generation !== update.generation) return;
			if (update.finished)
				await options.commitScale?.(update.scale, controller.signal);
			if (closed || generation !== update.generation) return;
			if (update.finished) {
				restoreInput?.();
				await options.afterCommit?.(controller.signal);
			}
			if (closed || generation !== update.generation) return;
			const rect = options.surface()?.getBoundingClientRect();
			if (rect) {
				// Re-read after engine layout: centered pages can change their margins.
				viewport.scrollLeft +=
					rect.left + point.x * options.getScale() - update.origin[0];
				viewport.scrollTop +=
					rect.top + point.y * options.getScale() - update.origin[1];
			}
		} catch (error) {
			if (!closed && generation === update.generation) options.onError?.(error);
		} finally {
			if (!closed && update.finished && generation === update.generation) {
				commitComplete = true;
				release();
			}
			applying = false;
			if (!closed && pending) schedule();
		}
	}
	function schedule() {
		if (!frame && !applying)
			frame = win.requestAnimationFrame(() => {
				void apply();
			});
	}
	const gesture = new PinchGesture(
		viewport,
		(state) => {
			if (closed) return;
			const { first, last, origin, offset, event } = state;
			if (event.cancelable) event.preventDefault();
			event.stopPropagation();
			suppressClickUntil = win.performance.now() + 400;
			if (first) {
				controller.abort();
				controller = new AbortController();
				generation++;
				commitComplete = false;
				pinching =
					event.type.startsWith("touch") || event.type.startsWith("pointer");
				// Wheel/trackpad zoom must capture its own current selection.
				if (!pinching) restoreInput = options.captureInput?.();
				restoreInput?.();
				const rect = options.surface()?.getBoundingClientRect();
				if (!rect) return;
				const scale = options.getScale();
				anchor = {
					x: (origin[0] - rect.left) / scale,
					y: (origin[1] - rect.top) / scale,
				};
			}
			if (!anchor) return;
			if ("touches" in event) touchCount = (event as TouchEvent).touches.length;
			pending = { scale: offset[0], origin, finished: last, generation };
			viewport.dataset.docsPinching = "true";
			schedule();
		},
		{
			pointer: { touch: true },
			eventOptions: { passive: false, capture: true },
			from: () => [options.getScale(), 0],
			scaleBounds: { min: options.min ?? 0.25, max: options.max ?? 3 },
			rubberband: false,
			threshold: 0,
		},
	);
	const blockGestureClick = (event: MouseEvent) => {
		if (event.detail && win.performance.now() < suppressClickUntil) {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	};
	viewport.addEventListener("click", blockGestureClick, true);
	return () => {
		closed = true;
		controller.abort();
		gesture.destroy();
		win.cancelAnimationFrame(frame);
		pending = undefined;
		delete viewport.dataset.docsPinching;
		viewport.style.touchAction = touchAction;
		viewport.removeEventListener("click", blockGestureClick, true);
		viewport.removeEventListener("pointermove", blockSelectionDrag, true);
		viewport.removeEventListener("pointerup", blockSelectionDrag, true);
		for (const type of ["pointerdown", "pointerup", "pointercancel"])
			viewport.removeEventListener(type, trackPointer as EventListener, true);
		viewport.removeEventListener("touchend", finishTouches, true);
		viewport.removeEventListener("touchcancel", finishTouches, true);
	};
}
