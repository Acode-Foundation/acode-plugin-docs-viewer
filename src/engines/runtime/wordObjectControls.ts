import { DragGesture } from "@use-gesture/vanilla";
import type { SuperDoc } from "superdoc";
import {
	selectedWordImage,
	selectedWordObject,
	imagePlacement,
	moveInlineImage,
	imageResize,
	transformWordImage,
} from "./wordObjects";
import {
	replaceWordSelection,
	wordSelectionClass,
	hasPreservedWordObject,
} from "./wordSelection";
import { wordGeometry } from "./wordSurface";

type WordEditor = NonNullable<SuperDoc["activeEditor"]>;
type Drag = {
	editor: WordEditor;
	pos: number;
	revision: number;
	rect: DOMRect;
	zoom: number;
	page?: DOMRect;
	handle: string;
	origin: { x: number; y: number };
	committing?: boolean;
	applying?: boolean;
	cancel: () => void;
};

/** Application-owned pointer controls; the engine remains the only document model. */
export function installWordObjects(
	viewport: HTMLElement,
	getEditor: () => WordEditor | null,
	writable: () => boolean,
	getRevision: () => number,
	onError: (error: unknown) => void,
	presentation = getEditor()?.presentationEditor,
) {
	const doc = viewport.ownerDocument,
		win = doc.defaultView!;
	const controls = doc.createElement("div");
	controls.className = "docs-object-controls";
	controls.hidden = true;
	controls.setAttribute("data-editor-ui-surface", "");
	viewport.append(controls);
	viewport.dataset.docsObjects = "true";
	let frame = 0,
		closed = false,
		dragging: Drag | undefined;
	let ghost: HTMLElement | undefined;
	let original: HTMLElement | undefined,
		originalVisibility = "";
	let preview: ReturnType<typeof imageResize> | undefined;
	let paint = 0,
		commitTimer: ReturnType<typeof setTimeout> | undefined;
	let settling: Animation | undefined;
	let pressedHandle: string | undefined;
	let pressedOrigin: { x: number; y: number } | undefined;
	const pointers = new Set<number>();

	function elementAt(pos: number) {
		const story = presentation?.getActiveStoryLocator?.();
		const elements = viewport.querySelectorAll<HTMLElement>(
			`.presentation-editor__pages [data-image-metadata][data-pm-start="${pos}"]`,
		);
		const point = story && presentation?.coordsAtPos(pos);
		return [...elements].find((element) => {
			const header = element.closest<HTMLElement>(
				"[data-sd-headerfooter-ref-id]",
			);
			if (!story) return !header;
			const rect = element.getBoundingClientRect();
			return (
				story.storyType === "headerFooterPart" &&
				header?.dataset.sdHeaderfooterRefId === story.refId &&
				(!point || (rect.bottom >= point.top && rect.top <= point.bottom))
			);
		});
	}
	function draw() {
		frame = 0;
		if (closed) return;
		if (dragging && !valid(dragging)) finishPreview();
		if (dragging) {
			if (preview)
				Object.assign(controls.style, {
					left: `${preview.left}px`,
					top: `${preview.top}px`,
					width: `${preview.width}px`,
					height: `${preview.height}px`,
				});
			return;
		}
		const image = selectedWordImage(getEditor());
		const element = image && elementAt(image.pos);
		controls.hidden =
			!writable() || !element || viewport.dataset.docsPinching === "true";
		if (!element || controls.hidden) return;
		const rect = element.getBoundingClientRect();
		const bounds = viewport.getBoundingClientRect();
		controls.hidden =
			rect.bottom <= bounds.top ||
			rect.top >= bounds.bottom ||
			rect.right <= bounds.left ||
			rect.left >= bounds.right;
		Object.assign(controls.style, {
			left: `${rect.left}px`,
			top: `${rect.top}px`,
			width: `${rect.width}px`,
			height: `${rect.height}px`,
			transform: "",
		});
	}
	const refresh = () => {
		if (!closed && !frame) frame = win.requestAnimationFrame(draw);
	};
	function valid(drag: Drag) {
		return (
			!closed &&
			writable() &&
			getEditor() === drag.editor &&
			(drag.applying || getRevision() === drag.revision) &&
			selectedWordImage(drag.editor)?.pos === drag.pos &&
			viewport.dataset.docsPinching !== "true"
		);
	}
	function finishPreview() {
		dragging = undefined;
		clearTimeout(commitTimer);
		win.cancelAnimationFrame(paint);
		settling?.cancel();
		settling = undefined;
		paint = 0;
		if (original) original.style.visibility = originalVisibility;
		original = undefined;
		preview = undefined;
		ghost?.remove();
		ghost = undefined;
		refresh();
	}
	function hideOriginal(element: HTMLElement) {
		if (original === element) return;
		if (original) original.style.visibility = originalVisibility;
		original = element;
		originalVisibility = element.style.visibility;
		element.style.visibility = "hidden";
	}
	for (const handle of ["move", "nw", "ne", "sw", "se"]) {
		const button = doc.createElement("button");
		button.type = "button";
		button.className = `docs-object-handle docs-object-handle--${handle}`;
		button.setAttribute(
			"aria-label",
			handle === "move" ? "Move image" : "Resize image",
		);
		controls.append(button);
	}
	const gesture = new DragGesture(
		controls,
		({ first, last, canceled, xy: [x, y], event, cancel }) => {
			event.stopPropagation();
			if (first) {
				if (dragging) finishPreview();
				const editor = getEditor(),
					image = selectedWordImage(editor);
				const element = image && elementAt(image.pos);
				if (!editor || !image || !element || !writable() || pointers.size > 1)
					return cancel();
				const rect = element.getBoundingClientRect();
				const handle = pressedHandle;
				if (!handle || !pressedOrigin) return cancel();
				const width = Number(image.node.attrs.size?.width) || rect.width;
				ghost = element.cloneNode(true) as HTMLElement;
				ghost.removeAttribute("data-image-metadata");
				ghost.removeAttribute("data-pm-start");
				ghost.removeAttribute("data-pm-end");
				for (const child of ghost.querySelectorAll(
					"[data-image-metadata], [data-pm-start], [data-pm-end]",
				)) {
					child.removeAttribute("data-image-metadata");
					child.removeAttribute("data-pm-start");
					child.removeAttribute("data-pm-end");
				}
				ghost.className = "docs-object-preview";
				ghost.removeAttribute("style");
				controls.prepend(ghost);
				hideOriginal(element);
				dragging = {
					editor,
					handle,
					origin: pressedOrigin,
					cancel,
					pos: image.pos,
					revision: getRevision(),
					rect,
					zoom: rect.width / width,
					page: element.closest(".superdoc-page")?.getBoundingClientRect(),
				};
			}
			const drag = dragging;
			if (!drag) return;
			if (canceled) {
				finishPreview();
				return;
			}
			if (!valid(drag) || pointers.size > 1) {
				finishPreview();
				return cancel();
			}
			const floating =
				imagePlacement(selectedWordImage(drag.editor)?.node.attrs) !== "inline";
			const handle = drag.handle;
			// Gesture libraries subtract their activation threshold from movement.
			// Use the original press so the grabbed corner never shifts under a finger.
			const dx = x - drag.origin.x,
				dy = y - drag.origin.y;
			const next =
				handle === "move"
					? {
							left: drag.rect.left + dx,
							top: drag.rect.top + dy,
							width: drag.rect.width,
							height: drag.rect.height,
						}
					: imageResize(drag.rect, handle, dx, dy, drag.zoom);
			preview = next;
			refresh();
			if (!last) return;
			try {
				const changed =
					handle === "move"
						? Math.hypot(dx, dy) > 3
						: Math.abs(next.width - drag.rect.width) > 0.5 ||
							Math.abs(next.height - drag.rect.height) > 0.5;
				if (changed) {
					drag.committing = true;
					drag.applying = true;
					if (handle === "move" && !floating) {
						const hit = wordGeometry(drag.editor, presentation).posAtCoords({
							left: x,
							top: y,
						});
						if (hit) moveInlineImage(drag.editor, hit.pos);
						drag.pos = selectedWordImage(drag.editor)?.pos ?? drag.pos;
					} else {
						transformWordImage(
							drag.editor,
							handle === "move"
								? undefined
								: {
										width: next.width / drag.zoom,
										height: next.height / drag.zoom,
									},
							floating && drag.page
								? {
										left: (next.left - drag.page.left) / drag.zoom,
										top: (next.top - drag.page.top) / drag.zoom,
									}
								: undefined,
						);
					}
				}
				drag.applying = false;
				if (drag.committing && getRevision() !== drag.revision) {
					drag.revision = getRevision();
					commitTimer = setTimeout(() => {
						finishPreview();
						onError(Error("The image layout did not finish."));
					}, 10000);
					return;
				}
			} catch (error) {
				onError(error);
			}
			finishPreview();
		},
		{
			eventOptions: { passive: false },
			preventDefault: true,
			pointer: { capture: true },
			threshold: 3,
		},
	);
	function down(event: PointerEvent) {
		pointers.add(event.pointerId);
		if (pointers.size > 1) {
			pressedHandle = undefined;
			pressedOrigin = undefined;
			const drag = dragging;
			finishPreview();
			drag?.cancel();
			return;
		}
		const element = event.target as Element;
		const handle = element.closest<HTMLElement>(".docs-object-handle");
		pressedHandle = handle
			? handle.classList.contains("docs-object-handle--move")
				? "move"
				: nearestImageCorner(
						controls.getBoundingClientRect(),
						event.clientX,
						event.clientY,
					)
			: undefined;
		pressedOrigin = pressedHandle
			? { x: event.clientX, y: event.clientY }
			: undefined;
		if (
			element.closest(
				".docs-object-controls, [data-image-metadata], .superdoc-image-resize-overlay, .docs-selection-handle",
			) ||
			viewport.dataset.docsPinching === "true"
		)
			return;
		// The touch controller commits selection only after distinguishing a tap from a scroll.
		if (event.pointerType === "touch") return;
		const editor = getEditor();
		if (!editor) return;
		if (!selectedWordObject(editor)) {
			if (hasPreservedWordObject(editor))
				replaceWordSelection(editor, editor.state.selection);
			return;
		}
		const hit = wordGeometry(editor, presentation).posAtCoords({
			left: event.clientX,
			top: event.clientY,
		});
		const at = hit?.pos ?? editor.state.selection.to;
		const Selection = wordSelectionClass(editor.state.selection);
		replaceWordSelection(
			editor,
			Selection.near(editor.state.doc.resolve(at), 1),
		);
		controls.hidden = true;
		refresh();
	}
	function up(event: PointerEvent) {
		pointers.delete(event.pointerId);
		if (event.type === "pointercancel") cancelGesture();
	}
	const editor = getEditor();
	editor?.on("selectionUpdate", refresh);
	const offLayout = presentation?.onLayoutUpdated(() => {
		const drag = dragging;
		if (drag?.committing && !paint && !settling) {
			const committed = elementAt(drag.pos);
			if (committed) hideOriginal(committed);
			// Inline images can reflow at their existing text position after resizing.
			// Settle the preview onto that layout before revealing the rendered image.
			paint = win.requestAnimationFrame(() => {
				if (dragging !== drag) return;
				const element = elementAt(drag.pos);
				if (!element || !valid(drag)) {
					finishPreview();
					return;
				}
				const from = controls.getBoundingClientRect();
				const to = element.getBoundingClientRect();
				hideOriginal(element);
				const style = (rect: DOMRect) => ({
					left: `${rect.left}px`,
					top: `${rect.top}px`,
					width: `${rect.width}px`,
					height: `${rect.height}px`,
				});
				preview = to;
				Object.assign(controls.style, style(to));
				if (
					controls.animate &&
					!win.matchMedia?.("(prefers-reduced-motion: reduce)").matches &&
					(["left", "top", "width", "height"] as const).some(
						(key) => Math.abs(from[key] - to[key]) > 1,
					)
				) {
					settling = controls.animate([style(from), style(to)], {
						duration: 100,
						easing: "ease-out",
					});
					void settling.finished.then(
						() => {
							if (dragging === drag) finishPreview();
						},
						() => {},
					);
					return;
				}
				paint = win.requestAnimationFrame(() => {
					if (dragging === drag) finishPreview();
				});
			});
		}
		refresh();
	});
	const finishTouches = (event: TouchEvent) => {
		if (!event.touches.length) {
			pointers.clear();
			pressedHandle = undefined;
			pressedOrigin = undefined;
		}
	};
	viewport.addEventListener("touchend", finishTouches, true);
	viewport.addEventListener("touchcancel", finishTouches, true);
	viewport.addEventListener("pointerdown", down, true);
	viewport.addEventListener("pointerup", up, true);
	viewport.addEventListener("pointercancel", up, true);
	viewport.addEventListener("scroll", refresh, { passive: true });
	win.addEventListener("resize", refresh);
	const cancelGesture = () => {
		const drag = dragging;
		if (drag && !drag.committing) {
			finishPreview();
			drag.cancel();
		}
	};
	win.addEventListener("blur", cancelGesture);
	const observer = new MutationObserver(refresh);
	observer.observe(viewport, {
		attributes: true,
		attributeFilter: ["data-docs-pinching"],
	});
	return {
		refresh,
		dispose() {
			closed = true;
			win.cancelAnimationFrame(frame);
			finishPreview();
			gesture.destroy();
			observer.disconnect();
			editor?.off("selectionUpdate", refresh);
			offLayout?.();
			viewport.removeEventListener("touchend", finishTouches, true);
			viewport.removeEventListener("touchcancel", finishTouches, true);
			viewport.removeEventListener("pointerdown", down, true);
			viewport.removeEventListener("pointerup", up, true);
			viewport.removeEventListener("pointercancel", up, true);
			viewport.removeEventListener("scroll", refresh);
			win.removeEventListener("resize", refresh);
			win.removeEventListener("blur", cancelGesture);
			controls.remove();
			delete viewport.dataset.docsObjects;
		},
	};
}

/** Overlapping 44px corner targets resolve by geometry, not DOM stacking order. */
export function nearestImageCorner(
	rect: { left: number; top: number; width: number; height: number },
	x: number,
	y: number,
) {
	return `${y < rect.top + rect.height / 2 ? "n" : "s"}${x < rect.left + rect.width / 2 ? "w" : "e"}`;
}
