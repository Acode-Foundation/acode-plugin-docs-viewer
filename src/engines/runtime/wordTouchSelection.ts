import type { SuperDoc } from "superdoc";
import { replaceWordSelection, wordSelectionClass } from "./wordSelection";
import { wordGeometry } from "./wordSurface";

type WordEditor = NonNullable<SuperDoc["activeEditor"]>;
const words = new Intl.Segmenter(undefined, { granularity: "word" });

/** Native touch selection (Android action mode, iOS callout) cannot follow the engine's hidden editing DOM.
 * Keep the engine authoritative for touch selection; ask Acode to show its menu. */
export function installWordTouchSelection(
	viewport: HTMLElement,
	getEditor: () => WordEditor | null,
	requestMenu: (point: { x: number; y: number }) => void,
	ownsPoint: (
		event: MouseEvent | PointerEvent,
		activateBody?: boolean,
	) => boolean = () => true,
	presentation = getEditor()?.presentationEditor,
	writable = () => true,
) {
	const doc = viewport.ownerDocument,
		win = doc.defaultView!;
	const geometry = () => {
		const editor = getEditor();
		return editor && wordGeometry(editor, presentation);
	};
	const tabIndex = viewport.getAttribute("tabindex");
	const bodySurface = doc.body.getAttribute("data-editor-ui-surface");
	viewport.tabIndex = -1;
	// SuperDoc retains its painted selection on application-owned UI surfaces.
	// Focus this non-editable surface, so touch selection does not open the IME.
	viewport.setAttribute("data-editor-ui-surface", "");
	let press:
		| {
				id: number;
				x: number;
				y: number;
				editor: WordEditor | null;
				left: number;
				top: number;
				target: Element;
		  }
		| undefined;
	let timer: ReturnType<typeof setTimeout>,
		frame = 0,
		dragFrame = 0,
		held = false,
		visible = false;
	let suppressUntil = 0,
		closed = false;
	let drag:
		| {
				id: number;
				editor: WordEditor;
				anchor: number;
				x: number;
				y: number;
				offsetX: number;
				offsetY: number;
		  }
		| undefined;
	const pointers = new Set<number>();
	const visibleViewport = () =>
		viewport.isConnected &&
		viewport.getBoundingClientRect().height > 0 &&
		(!win.frameElement || win.frameElement.getBoundingClientRect().height > 0);
	const currentPress = () =>
		press &&
		press.editor === getEditor() &&
		visibleViewport() &&
		press.left === viewport.scrollLeft &&
		press.top === viewport.scrollTop &&
		viewport.dataset.docsPinching !== "true";
	const handles = ["start", "end"].map((edge) => {
		const handle = doc.createElement("button");
		handle.className = `docs-selection-handle docs-selection-handle--${edge}`;
		handle.type = "button";
		handle.setAttribute(
			"aria-label",
			`${edge === "start" ? "Start" : "End"} of text selection`,
		);
		handle.hidden = true;
		doc.body.append(handle);
		return handle;
	});
	function select(anchor: number, head: number) {
		const editor = getEditor();
		if (!editor?.view) return;
		const Selection = wordSelectionClass(editor.state.selection);
		const anchorPosition = editor.state.doc.resolve(anchor);
		const headPosition = editor.state.doc.resolve(head);
		if (!anchorPosition.parent.inlineContent)
			anchor = Selection.near(anchorPosition, anchor < head ? 1 : -1).head;
		if (!headPosition.parent.inlineContent)
			head = Selection.near(headPosition, head < anchor ? 1 : -1).head;
		editor.view.dispatch(
			editor.state.tr.setSelection(
				Selection.fromJSON(editor.state.doc, {
					type: "text",
					anchor,
					head,
				}),
			),
		);
	}
	function selectWord(x: number, y: number) {
		const editor = getEditor(),
			hit = geometry()?.posAtCoords({ left: x, top: y });
		if (!editor || !hit) return false;
		const pos = editor.state.doc.resolve(hit.pos);
		if (!pos.parent.inlineContent) return false;
		const text = pos.parent.textBetween(
			0,
			pos.parent.content.size,
			"",
			"\ufffc",
		);
		const segment = [...words.segment(text)].find(
			(s) =>
				s.isWordLike &&
				pos.parentOffset >= s.index &&
				pos.parentOffset < s.index + s.segment.length,
		);
		if (!segment) return false;
		select(
			pos.start() + segment.index,
			pos.start() + segment.index + segment.segment.length,
		);
		visible = true;
		return true;
	}
	function edgePoint(editor: WordEditor, end: boolean) {
		const selection = editor.state.selection;
		const point = geometry()?.coordsAtPos(end ? selection.to : selection.from);
		if (point) return point;
		// AllSelection can end after a table, where there is no caret position.
		const rects = presentation?.getSelectionRects() || [];
		const rect = rects[end ? rects.length - 1 : 0];
		return rect
			? {
					left: end ? rect.right : rect.left,
					top: rect.top,
					bottom: rect.bottom,
				}
			: null;
	}
	function draw() {
		frame = 0;
		const editor = getEditor(),
			selection = editor?.state.selection;
		const show =
			!closed &&
			visible &&
			selection &&
			!selection.empty &&
			["text", "all"].includes(selection.toJSON().type);
		for (const [index, handle] of handles.entries()) {
			handle.hidden = !show || viewport.dataset.docsPinching === "true";
			if (handle.hidden || !editor || !selection) continue;
			const point = edgePoint(editor, !!index);
			if (!point) {
				handle.hidden = true;
				continue;
			}
			const bounds = viewport.getBoundingClientRect();
			handle.hidden = point.bottom < bounds.top || point.top > bounds.bottom;
			handle.style.left = `${point.left - 22}px`;
			handle.style.top = `${point.bottom + 2}px`;
		}
	}
	function refresh() {
		// A parent-window Acode menu makes this iframe's body the active element.
		// Keep the engine's own highlights visible while that UI owns focus.
		const selection = getEditor()?.state.selection;
		if (visible && selection && !selection.empty)
			doc.body.setAttribute("data-editor-ui-surface", "");
		else if (bodySurface === null)
			doc.body.removeAttribute("data-editor-ui-surface");
		if (!frame && !closed) frame = win.requestAnimationFrame(draw);
	}
	function showMenu() {
		if (closed || !visible) return;
		const editor = getEditor(),
			selection = editor?.state.selection;
		if (
			!editor ||
			!selection ||
			selection.empty ||
			!["text", "all"].includes(selection.toJSON().type)
		)
			return;
		const point = edgePoint(editor, true);
		if (!point) return;
		viewport.focus({ preventScroll: true });
		refresh();
		requestMenu({ x: point.left, y: point.bottom + 12 });
	}
	function down(event: PointerEvent) {
		if (
			closed ||
			event.pointerType !== "touch" ||
			(event.target as Element).closest(
				".docs-object-controls, .docs-selection-handle",
			)
		)
			return;
		// Stop SuperDoc's pointer-down focus/drag selection, but do not prevent native pan.
		event.stopPropagation();
		pointers.add(event.pointerId);
		clearTimeout(timer);
		if (pointers.size !== 1 || viewport.dataset.docsPinching === "true") {
			held = false;
			press = undefined;
			handles.forEach((handle) => {
				handle.hidden = true;
			});
			return;
		}
		press = {
			id: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			editor: getEditor(),
			left: viewport.scrollLeft,
			top: viewport.scrollTop,
			target: event.target as Element,
		};
		held = false;
		if (!ownsPoint(event) || press.target.closest("[data-image-metadata]"))
			return;
		timer = setTimeout(() => {
			if (press && pointers.size === 1 && currentPress())
				held = selectWord(press.x, press.y);
		}, 500);
	}
	function move(event: PointerEvent) {
		if (!pointers.has(event.pointerId)) return;
		event.stopPropagation();
		if (
			press &&
			(!currentPress() ||
				Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10)
		) {
			clearTimeout(timer);
			press = undefined;
			held = false;
		}
	}
	function up(event: PointerEvent) {
		if (!pointers.has(event.pointerId)) return;
		event.stopPropagation();
		const tap =
			currentPress() &&
			press?.id === event.pointerId &&
			Math.hypot(event.clientX - press.x, event.clientY - press.y) <= 10
				? press
				: undefined;
		pointers.delete(event.pointerId);
		clearTimeout(timer);
		press = undefined;
		if (held) {
			event.preventDefault();
			event.stopImmediatePropagation();
			held = false;
			suppressUntil = performance.now() + 500;
			showMenu();
		} else if (tap && writable() && ownsPoint(event, true)) {
			const editor = getEditor();
			if (!editor) return;
			const image = tap.target.closest<HTMLElement>("[data-image-metadata]");
			const at = image
				? Number(image.dataset.pmStart)
				: geometry()?.posAtCoords({ left: event.clientX, top: event.clientY })
						?.pos;
			if (
				at === undefined ||
				!Number.isInteger(at) ||
				at < 0 ||
				at > editor.state.doc.content.size
			)
				return;
			const Selection = wordSelectionClass(editor.state.selection);
			const selection =
				image && editor.state.doc.nodeAt(at)?.type.name === "image"
					? Selection.fromJSON(editor.state.doc, { type: "node", anchor: at })
					: Selection.near(editor.state.doc.resolve(at), 1);
			visible = false;
			replaceWordSelection(editor, selection);
			refresh();
			// Explicit text taps may open the keyboard; selecting an image need not.
			if (!image) editor.focus();
		}
	}
	function contextmenu(event: MouseEvent) {
		if (!press && !held) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		if (!held && press && currentPress() && ownsPoint(event))
			held = selectWord(press.x, press.y);
	}
	function doubleClick(event: MouseEvent) {
		if (
			!ownsPoint(event) ||
			(event.target as Element).closest(
				".docs-object-controls, [data-image-metadata]",
			)
		)
			return;
		if (selectWord(event.clientX, event.clientY)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			showMenu();
		}
	}
	function click(event: MouseEvent) {
		if (event.detail && performance.now() < suppressUntil) {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	}
	function mouseDown(event: MouseEvent) {
		// Android emits compatibility mouse events after touch release. Their default
		// focus would reopen the IME after a hold and duplicate confirmed-tap focus.
		const touch = (
			event as MouseEvent & {
				sourceCapabilities?: { firesTouchEvents: boolean };
			}
		).sourceCapabilities?.firesTouchEvents;
		if (touch) {
			event.preventDefault();
			event.stopPropagation();
		}
	}
	function cancel(event: PointerEvent) {
		if (pointers.has(event.pointerId)) event.stopPropagation();
		pointers.delete(event.pointerId);
		clearTimeout(timer);
		press = undefined;
		held = false;
	}
	function cancelPress() {
		pointers.clear();
		clearTimeout(timer);
		press = undefined;
		held = false;
		win.cancelAnimationFrame(dragFrame);
		dragFrame = 0;
		drag = undefined;
	}
	function scroll() {
		if (press) {
			clearTimeout(timer);
			press = undefined;
			held = false;
		}
		refresh();
	}
	function finishTouches(event: TouchEvent) {
		// Pinch consumes pointerup through its committed layout. Touch completion
		// still arrives, and must release this controller's finger tracking too.
		if (event.touches.length) return;
		pointers.clear();
		clearTimeout(timer);
		press = undefined;
		held = false;
	}
	const events = {
		pointerdown: down,
		pointermove: move,
		pointerup: up,
		pointercancel: cancel,
		touchend: finishTouches,
		touchcancel: finishTouches,
		contextmenu,
		dblclick: doubleClick,
		mousedown: mouseDown,
		click,
	};
	for (const [type, fn] of Object.entries(events))
		viewport.addEventListener(type, fn as EventListener, true);
	function moveHandle() {
		dragFrame = 0;
		if (!drag || closed || drag.editor !== getEditor()) return;
		const hit = geometry()?.posAtCoords({ left: drag.x, top: drag.y });
		if (hit) {
			select(drag.anchor, hit.pos);
			refresh();
		}
	}
	for (const [index, handle] of handles.entries()) {
		handle.onpointerdown = (event) => {
			const editor = getEditor(),
				selection = editor?.state.selection;
			const point = editor && edgePoint(editor, !!index);
			if (!editor || !selection || !point) return;
			event.preventDefault();
			event.stopPropagation();
			drag = {
				editor,
				id: event.pointerId,
				anchor: index ? selection.from : selection.to,
				x: point.left,
				y: (point.top + point.bottom) / 2,
				offsetX: event.clientX - point.left,
				offsetY: event.clientY - (point.top + point.bottom) / 2,
			};
			handle.setPointerCapture(event.pointerId);
		};
		handle.onpointermove = (event) => {
			if (!drag || event.pointerId !== drag.id) return;
			event.preventDefault();
			drag.x = event.clientX - drag.offsetX;
			drag.y = event.clientY - drag.offsetY;
			if (!dragFrame) dragFrame = win.requestAnimationFrame(moveHandle);
		};
		handle.onpointerup = (event) => {
			if (!drag || event.pointerId !== drag.id) return;
			if (dragFrame) {
				win.cancelAnimationFrame(dragFrame);
				moveHandle();
			}
			drag = undefined;
			handle.releasePointerCapture(event.pointerId);
			showMenu();
		};
		handle.onpointercancel = () => {
			win.cancelAnimationFrame(dragFrame);
			dragFrame = 0;
			drag = undefined;
		};
	}
	const editor = getEditor();
	editor?.on("selectionUpdate", refresh);
	const offLayout = presentation?.onLayoutUpdated(refresh);
	presentation?.on?.("activeSurfaceChange", cancelPress);
	viewport.addEventListener("scroll", scroll, { passive: true });
	win.addEventListener("blur", cancelPress);
	const resize = new ResizeObserver(() => {
		if (!visibleViewport()) cancelPress();
	});
	resize.observe(viewport);
	if (win.frameElement) resize.observe(win.frameElement);
	win.addEventListener("resize", refresh);
	return {
		refresh,
		showMenu: () => {
			visible = true;
			showMenu();
		},
		dispose() {
			closed = true;
			cancelPress();
			resize.disconnect();
			clearTimeout(timer);
			win.cancelAnimationFrame(frame);
			win.cancelAnimationFrame(dragFrame);
			for (const [type, fn] of Object.entries(events))
				viewport.removeEventListener(type, fn as EventListener, true);
			editor?.off("selectionUpdate", refresh);
			offLayout?.();
			presentation?.off?.("activeSurfaceChange", cancelPress);
			viewport.removeEventListener("scroll", scroll);
			win.removeEventListener("blur", cancelPress);
			win.removeEventListener("resize", refresh);
			handles.forEach((handle) => handle.remove());
			viewport.removeAttribute("data-editor-ui-surface");
			if (bodySurface === null)
				doc.body.removeAttribute("data-editor-ui-surface");
			else doc.body.setAttribute("data-editor-ui-surface", bodySurface);
			if (tabIndex === null) viewport.removeAttribute("tabindex");
			else viewport.setAttribute("tabindex", tabIndex);
		},
	};
}
