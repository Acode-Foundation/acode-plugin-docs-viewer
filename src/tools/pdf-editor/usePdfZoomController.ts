import {
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import {
	applyPdfViewportOffset,
	clearPdfLiveZoomPreview,
	constrainPdfViewportOffset,
	createPdfLiveZoomPreview,
	finishPdfLiveZoomPreview,
	type PdfLiveZoomPreview,
	type PdfViewportOffset,
	restorePdfViewportAnchor,
	updatePdfLiveZoomPreview,
} from "./lib/pdfLiveZoom";
import {
	capturePdfZoomAnchor,
	pdfElementBounds,
	movePdfZoomAnchor,
	type PdfZoomAnchor,
	type PdfZoomPoint,
} from "./lib/pdfZoom";
import usePdfTouchGesture, { type PdfTouchPoint } from "./usePdfTouchGesture";

export interface PdfViewerHandle {
	zoomBy(amount: number): void;
	zoomTo(value: number): void;
}

export interface PdfPinchZoomEvent {
	phase: "update" | "end";
	value: number;
}

export interface PdfNavigationGesture {
	active: boolean;
	sessionId: number;
}

interface PdfZoomControllerOptions {
	initialOffset?: PdfViewportOffset;
	onPinchZoom?: (event: PdfPinchZoomEvent) => void;
	onSnapTo100?: () => void;
	snapTo100?: boolean;
}

interface PdfPinchState {
	anchor: PdfZoomAnchor;
	distance: number;
	displayedZoom: number;
	latestAnchor: PdfZoomAnchor;
	moved: boolean;
	rawZoom: number;
	snappedTo100: boolean;
	zoom: number;
}

interface PdfPinchFrame {
	anchor: PdfZoomAnchor;
	value: number;
}

const SNAP_CAPTURE_DISTANCE = 4;
const SNAP_RELEASE_DISTANCE = 8;

export default function usePdfZoomController<T extends HTMLElement>(
	containerRef: RefObject<T | null>,
	surfaceRef: RefObject<HTMLElement | null>,
	pagesRef: RefObject<HTMLElement | null>,
	zoom: number,
	onZoom: (zoom: number) => void,
	options: PdfZoomControllerOptions = {},
) {
	const { onPinchZoom, onSnapTo100, snapTo100 = false } = options;
	const pointerPositions = useRef(new Map<number, { x: number; y: number }>());
	const pinchStart = useRef<PdfPinchState | undefined>(undefined);
	const livePreview = useRef<PdfLiveZoomPreview | undefined>(undefined);
	const viewportOffset = useRef<PdfViewportOffset>(
		options.initialOffset || { x: 0, y: 0 },
	);
	const pendingPinchFrame = useRef<PdfPinchFrame | undefined>(undefined);
	const animationFrame = useRef<number | undefined>(undefined);
	const navigationGestureRef = useRef<PdfNavigationGesture>({
		active: false,
		sessionId: 0,
	});
	const [navigationGesture, setNavigationGesture] =
		useState<PdfNavigationGesture>(navigationGestureRef.current);
	const pendingZoom = useRef<
		| { anchor: PdfZoomAnchor; offset: PdfViewportOffset; value: number }
		| undefined
	>(undefined);
	const requestedZoom = useRef(zoom);
	const applyZoom = useCallback(
		(value: number, anchor?: PdfZoomAnchor) => {
			const nextZoom = Math.max(50, Math.min(300, value));
			if (nextZoom === requestedZoom.current) {
				const container = containerRef.current;
				const pages = pagesRef.current;
				if (anchor && zoom === nextZoom && container && pages)
					viewportOffset.current = restorePdfViewportAnchor(
						container,
						pages,
						anchor,
						viewportOffset.current,
					);
				else
					pendingZoom.current = anchor
						? {
								anchor,
								offset: viewportOffset.current,
								value: nextZoom,
							}
						: undefined;
				return;
			}
			requestedZoom.current = nextZoom;
			pendingZoom.current = anchor
				? { anchor, offset: viewportOffset.current, value: nextZoom }
				: undefined;
			onZoom(nextZoom);
		},
		[containerRef, onZoom, pagesRef, zoom],
	);
	const zoomTo = useCallback(
		(value: number, point?: PdfZoomPoint) => {
			const container = containerRef.current;
			if (!container || !pdfElementBounds(container)) return;
			const anchor = container
				? capturePdfZoomAnchor(container, point)
				: undefined;
			applyZoom(value, anchor);
		},
		[applyZoom, containerRef],
	);
	const zoomBy = useCallback(
		(amount: number) => zoomTo(requestedZoom.current + amount),
		[zoomTo],
	);
	const renderPinchFrame = useCallback(() => {
		animationFrame.current = undefined;
		const frame = pendingPinchFrame.current;
		pendingPinchFrame.current = undefined;
		if (!frame || !livePreview.current) return;
		updatePdfLiveZoomPreview(livePreview.current, frame.value, frame.anchor);
		onPinchZoom?.({ phase: "update", value: frame.value });
	}, [onPinchZoom]);
	const schedulePinchFrame = useCallback(
		(frame: PdfPinchFrame) => {
			pendingPinchFrame.current = frame;
			if (animationFrame.current !== undefined) return;
			animationFrame.current = window.requestAnimationFrame(renderPinchFrame);
		},
		[renderPinchFrame],
	);
	const flushPinchFrame = useCallback(() => {
		if (animationFrame.current !== undefined) {
			window.cancelAnimationFrame(animationFrame.current);
			animationFrame.current = undefined;
		}
		renderPinchFrame();
	}, [renderPinchFrame]);
	const finishPinch = useCallback(() => {
		const pinch = pinchStart.current;
		pinchStart.current = undefined;
		if (!pinch) return;
		if (!pinch.moved) {
			pendingPinchFrame.current = undefined;
			if (animationFrame.current !== undefined)
				window.cancelAnimationFrame(animationFrame.current);
			animationFrame.current = undefined;
			clearPdfLiveZoomPreview(livePreview.current);
			const pages = pagesRef.current;
			if (pages) applyPdfViewportOffset(pages, viewportOffset.current);
			livePreview.current = undefined;
			return;
		}
		flushPinchFrame();
		const finalZoom = Math.round(pinch.displayedZoom);
		if (livePreview.current)
			updatePdfLiveZoomPreview(
				livePreview.current,
				finalZoom,
				pinch.latestAnchor,
			);
		onPinchZoom?.({ phase: "end", value: finalZoom });
		if (finalZoom === requestedZoom.current) {
			const preview = livePreview.current;
			if (preview)
				viewportOffset.current = finishPdfLiveZoomPreview(
					preview,
					pinch.latestAnchor,
				);
			livePreview.current = undefined;
			return;
		}
		requestedZoom.current = finalZoom;
		pendingZoom.current = {
			anchor: pinch.latestAnchor,
			offset: livePreview.current?.offset ?? viewportOffset.current,
			value: finalZoom,
		};
		onZoom(finalZoom);
	}, [flushPinchFrame, onPinchZoom, onZoom, pagesRef]);
	const updateGesture = useCallback(
		(points: PdfTouchPoint[]) => {
			if (!containerRef.current || !pdfElementBounds(containerRef.current))
				return;
			if (points.length >= 2 && !navigationGestureRef.current.active) {
				const nextGesture = {
					active: true,
					sessionId: navigationGestureRef.current.sessionId + 1,
				};
				navigationGestureRef.current = nextGesture;
				setNavigationGesture(nextGesture);
			} else if (points.length === 0 && navigationGestureRef.current.active) {
				const nextGesture = {
					...navigationGestureRef.current,
					active: false,
				};
				navigationGestureRef.current = nextGesture;
				setNavigationGesture(nextGesture);
			}
			if (points.length !== 2) {
				finishPinch();
				return;
			}
			const distance = Math.hypot(
				points[0].x - points[1].x,
				points[0].y - points[1].y,
			);
			const midpoint = {
				clientX: (points[0].x + points[1].x) / 2,
				clientY: (points[0].y + points[1].y) / 2,
			};
			if (distance === 0) return;
			if (!pinchStart.current) {
				const container = containerRef.current;
				const surface = surfaceRef.current;
				const pages = pagesRef.current;
				const anchor = container
					? capturePdfZoomAnchor(container, midpoint)
					: undefined;
				const preview =
					container && surface && pages && anchor
						? createPdfLiveZoomPreview(
								container,
								surface,
								pages,
								anchor,
								requestedZoom.current,
								viewportOffset.current,
							)
						: undefined;
				if (anchor && preview) {
					livePreview.current = preview;
					pinchStart.current = {
						anchor,
						distance,
						displayedZoom: requestedZoom.current,
						latestAnchor: anchor,
						moved: false,
						rawZoom: requestedZoom.current,
						snappedTo100: snapTo100 && requestedZoom.current === 100,
						zoom: requestedZoom.current,
					};
				}
			} else {
				const rawZoom = Math.max(
					50,
					Math.min(
						300,
						pinchStart.current.zoom * (distance / pinchStart.current.distance),
					),
				);
				const latestAnchor = movePdfZoomAnchor(
					pinchStart.current.anchor,
					midpoint,
				);
				const magneticZoom = getMagneticZoom(
					pinchStart.current,
					rawZoom,
					snapTo100,
				);
				pinchStart.current.displayedZoom = magneticZoom.value;
				pinchStart.current.latestAnchor = latestAnchor;
				pinchStart.current.moved = true;
				pinchStart.current.rawZoom = rawZoom;
				pinchStart.current.snappedTo100 = magneticZoom.snapped;
				if (magneticZoom.entered) onSnapTo100?.();
				schedulePinchFrame({
					anchor: latestAnchor,
					value: magneticZoom.value,
				});
			}
		},
		[
			containerRef,
			finishPinch,
			onSnapTo100,
			pagesRef,
			schedulePinchFrame,
			snapTo100,
			surfaceRef,
		],
	);
	// iOS WebKit only lets touch events (not pointer events) stop native panning
	// during a two-finger gesture, so touch events drive pinch where available.
	// Touch events drive the gesture, but the pinch fingers' pointers are still
	// captured so child handlers (highlights, resizes) see them cancelled.
	const touchPointers = useRef(new Set<number>());
	const captureTouchPointers = useCallback(() => {
		const container = containerRef.current;
		if (!container || !navigationGestureRef.current.active) return;
		for (const id of touchPointers.current)
			if (!container.hasPointerCapture?.(id))
				try {
					container.setPointerCapture?.(id);
				} catch {
					/* The pointer already ended. */
				}
	}, [containerRef]);
	const updateTouches = useCallback(
		(points: PdfTouchPoint[]) => {
			pointerPositions.current.clear();
			updateGesture(points);
			captureTouchPointers();
		},
		[captureTouchPointers, updateGesture],
	);
	const touchActive = usePdfTouchGesture(containerRef, updateTouches);
	const updatePointer = useCallback(
		(event: ReactPointerEvent, action: "cancel" | "down" | "move" | "up") => {
			if (event.pointerType !== "touch") return;
			if (action === "up" || action === "cancel")
				touchPointers.current.delete(event.pointerId);
			else if (action === "down") touchPointers.current.add(event.pointerId);
			if (touchActive.current) {
				if (action === "down") captureTouchPointers();
				return;
			}
			if (action === "up" || action === "cancel")
				pointerPositions.current.delete(event.pointerId);
			else if (
				action === "down" ||
				pointerPositions.current.has(event.pointerId)
			)
				pointerPositions.current.set(event.pointerId, {
					x: event.clientX,
					y: event.clientY,
				});
			if (pointerPositions.current.size === 2) {
				if (!navigationGestureRef.current.active)
					captureNavigationPointers(
						event.currentTarget,
						pointerPositions.current.keys(),
					);
				event.preventDefault();
			}
			updateGesture([...pointerPositions.current.values()]);
		},
		[captureTouchPointers, touchActive, updateGesture],
	);
	const getNavigationGesture = useCallback(
		() => navigationGestureRef.current,
		[],
	);

	useLayoutEffect(() => {
		const pending = pendingZoom.current;
		const container = containerRef.current;
		const pages = pagesRef.current;
		if (pending?.value === zoom && container && pages) {
			const preview = livePreview.current;
			viewportOffset.current = preview
				? finishPdfLiveZoomPreview(preview, pending.anchor)
				: restorePdfViewportAnchor(
						container,
						pages,
						pending.anchor,
						pending.offset,
					);
			livePreview.current = undefined;
			pendingZoom.current = undefined;
			requestedZoom.current = zoom;
		} else if (!pending) requestedZoom.current = zoom;
	}, [containerRef, pagesRef, zoom]);

	useEffect(() => {
		const container = containerRef.current;
		const pages = pagesRef.current;
		if (!container || !pages) return;
		let hidden = false,
			restoreFrame = 0,
			scrollFrame = 0;
		let saved:
			| {
					width: number;
					height: number;
					left: number;
					top: number;
					anchor?: PdfZoomAnchor;
			  }
			| undefined;
		const remember = () => {
			scrollFrame = 0;
			const bounds = pdfElementBounds(container);
			if (
				!bounds ||
				!pdfElementBounds(pages) ||
				livePreview.current ||
				pendingZoom.current ||
				restoreFrame
			)
				return;
			saved = {
				width: bounds.width,
				height: bounds.height,
				left: container.scrollLeft,
				top: container.scrollTop,
				anchor: capturePdfZoomAnchor(container),
			};
		};
		const cancelRestore = () => {
			window.cancelAnimationFrame(restoreFrame);
			restoreFrame = 0;
		};
		const suspend = () => {
			hidden = true;
			cancelRestore();
			window.cancelAnimationFrame(scrollFrame);
			scrollFrame = 0;
			if (animationFrame.current !== undefined)
				window.cancelAnimationFrame(animationFrame.current);
			animationFrame.current = undefined;
			pendingPinchFrame.current = undefined;
			pinchStart.current = undefined;
			pendingZoom.current = undefined;
			clearPdfLiveZoomPreview(livePreview.current);
			livePreview.current = undefined;
			applyPdfViewportOffset(pages, viewportOffset.current);
			for (const id of [
				...pointerPositions.current.keys(),
				...touchPointers.current,
			])
				if (container.hasPointerCapture?.(id))
					container.releasePointerCapture(id);
			pointerPositions.current.clear();
			touchPointers.current.clear();
			if (navigationGestureRef.current.active) {
				navigationGestureRef.current = {
					...navigationGestureRef.current,
					active: false,
				};
				setNavigationGesture(navigationGestureRef.current);
			}
		};
		const measure = () => {
			const bounds = pdfElementBounds(container);
			if (!bounds || !pdfElementBounds(pages)) {
				suspend();
				return;
			}
			if (livePreview.current || pendingZoom.current) return;
			const changed =
				saved &&
				(saved.width !== bounds.width || saved.height !== bounds.height);
			if (!saved || hidden || changed || restoreFrame) {
				cancelRestore();
				// Let React commit the visible width before restoring page-relative position.
				restoreFrame = window.requestAnimationFrame(() => {
					restoreFrame = window.requestAnimationFrame(() => {
						restoreFrame = 0;
						const current = pdfElementBounds(container);
						if (!current || !pdfElementBounds(pages)) return;
						if (!saved) {
							viewportOffset.current = constrainPdfViewportOffset(
								container,
								pages,
								viewportOffset.current,
							);
						} else if (
							saved.width === current.width &&
							saved.height === current.height
						) {
							applyPdfViewportOffset(pages, viewportOffset.current);
							container.scrollLeft = saved.left;
							container.scrollTop = saved.top;
						} else if (saved.anchor) {
							viewportOffset.current = restorePdfViewportAnchor(
								container,
								pages,
								{
									...saved.anchor,
									clientX: current.left + current.width / 2,
									clientY: current.top + current.height / 2,
								},
								viewportOffset.current,
							);
						}
						hidden = false;
						remember();
					});
				});
			} else {
				hidden = false;
				viewportOffset.current = constrainPdfViewportOffset(
					container,
					pages,
					viewportOffset.current,
				);
				remember();
			}
		};
		const scroll = () => {
			if (!hidden && !scrollFrame && !restoreFrame)
				scrollFrame = window.requestAnimationFrame(remember);
		};
		const interact = () => {
			cancelRestore();
			hidden = false;
			remember();
		};
		const observer = new ResizeObserver(measure);
		observer.observe(container);
		observer.observe(pages);
		container.addEventListener("scroll", scroll, { passive: true });
		container.addEventListener("pointerdown", interact, { passive: true });
		measure();
		return () => {
			observer.disconnect();
			cancelRestore();
			window.cancelAnimationFrame(scrollFrame);
			container.removeEventListener("scroll", scroll);
			container.removeEventListener("pointerdown", interact);
		};
	}, [containerRef, pagesRef]);

	useEffect(
		() => () => {
			if (animationFrame.current !== undefined)
				window.cancelAnimationFrame(animationFrame.current);
			clearPdfLiveZoomPreview(livePreview.current);
		},
		[],
	);

	return {
		getNavigationGesture,
		navigationGesture,
		updatePointer,
		zoomBy,
		zoomTo,
	};
}

function captureNavigationPointers(
	element: Element,
	pointerIds: Iterable<number>,
) {
	for (const pointerId of pointerIds) element.setPointerCapture?.(pointerId);
}

function getMagneticZoom(
	pinch: PdfPinchState,
	rawZoom: number,
	enabled: boolean,
) {
	if (!enabled) return { entered: false, snapped: false, value: rawZoom };
	if (pinch.snappedTo100) {
		const released = Math.abs(rawZoom - 100) > SNAP_RELEASE_DISTANCE;
		return {
			entered: false,
			snapped: !released,
			value: released ? rawZoom : 100,
		};
	}
	const entered =
		Math.abs(rawZoom - 100) <= SNAP_CAPTURE_DISTANCE ||
		crossed100(pinch.rawZoom, rawZoom);
	return {
		entered,
		snapped: entered,
		value: entered ? 100 : rawZoom,
	};
}

function crossed100(previous: number, next: number) {
	return (previous < 100 && next > 100) || (previous > 100 && next < 100);
}
