import { type RefObject, useEffect, useRef } from "react";

export interface PdfTouchPoint {
	x: number;
	y: number;
}

export default function usePdfTouchGesture(
	containerRef: RefObject<HTMLElement | null>,
	onTouches: (points: PdfTouchPoint[]) => void,
) {
	const active = useRef(false);
	const navigating = useRef(false);

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;
		// Only fingers that went down in the viewer count; a stylus draws.
		const tracked = new Set<number>();
		const reset = () => {
			if (!active.current) return;
			onTouches([]);
			active.current = false;
			navigating.current = false;
		};
		const update = (event: TouchEvent) => {
			const present = new Set(
				Array.from(event.touches, (touch) => touch.identifier),
			);
			for (const id of tracked) if (!present.has(id)) tracked.delete(id);
			// A touchend lost with a removed target leaves an ended gesture behind.
			if (event.type === "touchstart") {
				if (!tracked.size) reset();
				for (const touch of Array.from(event.changedTouches))
					if ((touch as { touchType?: string }).touchType !== "stylus")
						tracked.add(touch.identifier);
			}
			if (!tracked.size && !active.current) return;
			active.current = true;
			const points = Array.from(event.touches)
				.filter((touch) => tracked.has(touch.identifier))
				.map((touch) => ({ x: touch.clientX, y: touch.clientY }));
			if (points.length >= 2) navigating.current = true;
			if (navigating.current && event.cancelable) event.preventDefault();
			if (points.length === 0) reset();
			else onTouches(points);
		};
		const options = { passive: false };
		container.addEventListener("touchstart", update, options);
		container.addEventListener("touchmove", update, options);
		container.addEventListener("touchend", update, options);
		container.addEventListener("touchcancel", update, options);
		return () => {
			container.removeEventListener("touchstart", update);
			container.removeEventListener("touchmove", update);
			container.removeEventListener("touchend", update);
			container.removeEventListener("touchcancel", update);
		};
	}, [containerRef, onTouches]);

	return active;
}
