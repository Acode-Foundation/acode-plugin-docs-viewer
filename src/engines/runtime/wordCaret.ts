import type { SuperDoc } from "superdoc";
import { paintedWordElement } from "./wordSurface";

/** Font-sized insertion caret, aligned to the painted run's baseline, not its line box. */
export function caretFontBox(
	baseline: number,
	fontSize: number,
	ascent: number,
	descent: number,
) {
	const ratio = ascent > 0 && descent >= 0 ? ascent / (ascent + descent) : 0.8;
	return { top: baseline - fontSize * ratio, height: fontSize };
}

export function installWordCaret(editor: SuperDoc, viewport: HTMLElement) {
	const doc = viewport.ownerDocument,
		win = doc.defaultView!;
	const presentation = editor.activeEditor?.presentationEditor;
	const overlay = presentation?.overlayElement;
	if (!overlay) return () => {};
	let frame = 0,
		closed = false;
	const context = doc.createElement("canvas").getContext("2d");
	const fonts = new Map<string, { ascent: number; descent: number }>();
	function update() {
		win.cancelAnimationFrame(frame);
		frame = 0;
		const active = presentation?.getActiveEditor?.() || editor.activeEditor;
		if (closed || !active?.state.selection.empty) return;
		const caret = overlay!.querySelector<HTMLElement>(
			".presentation-editor__selection-caret",
		);
		const pos = active.state.selection.head;
		const element = paintedWordElement(active!, pos, presentation);
		if (!caret || !element || !element.isConnected) return;
		const scale =
			new DOMMatrixReadOnly(win.getComputedStyle(overlay!).transform).a || 1;
		const start = Number(element.dataset.pmStart),
			end = Number(element.dataset.pmEnd);
		const length = element.textContent?.length || 0;
		let offset =
			end - start === length
				? Math.max(0, Math.min(length, pos - start))
				: pos <= (start + end) / 2
					? 0
					: length;
		const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		let text = walker.nextNode();
		while (text && offset > (text.textContent?.length || 0)) {
			offset -= text.textContent?.length || 0;
			text = walker.nextNode();
		}
		const run = text?.parentElement || element;
		const style = win.getComputedStyle(run);
		const runSize = parseFloat(style.fontSize);
		if (!runSize) return;
		const storedSize = active.state.storedMarks?.find(
			(mark) => mark.type.name === "textStyle",
		)?.attrs.fontSize;
		const fontSize =
			typeof storedSize === "string" && parseFloat(storedSize) > 0
				? parseFloat(storedSize) * (storedSize.endsWith("pt") ? 4 / 3 : 1)
				: runSize;
		const font = `${style.fontStyle} ${style.fontWeight} ${runSize}px ${style.fontFamily}`;
		let metrics = fonts.get(font);
		if (!metrics) {
			if (context) context.font = font;
			const measured = context?.measureText("Mg");
			metrics = {
				ascent: measured?.fontBoundingBoxAscent || runSize * 0.8,
				descent: measured?.fontBoundingBoxDescent || runSize * 0.2,
			};
			if (fonts.size > 64) fonts.clear();
			fonts.set(font, metrics);
		}
		let rect: DOMRect;
		if (text) {
			const range = doc.createRange();
			range.setStart(text, offset);
			range.collapse(true);
			rect = range.getBoundingClientRect();
		} else rect = element.getBoundingClientRect();
		if (!rect.height) return;
		const parent = caret.offsetParent as HTMLElement | null;
		if (!parent) return;
		const origin = parent.getBoundingClientRect();
		const baseline = text
			? (rect.bottom - origin.top) / scale - metrics.descent
			: (rect.top - origin.top) / scale +
				(rect.height / scale - runSize) / 2 +
				metrics.ascent;
		const box = caretFontBox(
			baseline,
			fontSize,
			metrics.ascent,
			metrics.descent,
		);
		// Correct the engine's existing visual caret. Input, blink/focus visibility,
		// selections and history remain owned by SuperDoc.
		caret.style.height = `${box.height}px`;
		caret.style.top = `${box.top}px`;
		if (text) caret.style.left = `${(rect.left - origin.left) / scale}px`;
	}
	const schedule = () => {
		if (!frame && !closed) frame = win.requestAnimationFrame(update);
	};
	// The engine creates its caret in RAF. Correct that new node in the mutation
	// microtask before it is painted; observing attributes would cause a loop.
	const observer = new MutationObserver(update);
	observer.observe(overlay, { childList: true, subtree: true });
	presentation!.on("layoutUpdated", schedule);
	presentation!.on("activeSurfaceChange", schedule);
	editor.activeEditor?.on("selectionUpdate", schedule);
	viewport.addEventListener("scroll", schedule, { passive: true });
	schedule();
	return () => {
		closed = true;
		observer.disconnect();
		win.cancelAnimationFrame(frame);
		presentation!.off("layoutUpdated", schedule);
		presentation!.off("activeSurfaceChange", schedule);
		editor.activeEditor?.off("selectionUpdate", schedule);
		viewport.removeEventListener("scroll", schedule);
		fonts.clear();
	};
}
