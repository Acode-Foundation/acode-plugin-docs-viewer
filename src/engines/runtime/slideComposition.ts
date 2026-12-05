import type { EditorView } from "prosemirror-view";

/** Let the native IME and ProseMirror finish before removing their input surface. */
export function finishSlideComposition(
	view: Pick<EditorView, "dom" | "composing">,
	signal: AbortSignal,
): Promise<boolean> {
	if (signal.aborted) return Promise.resolve(false);
	if (!view.composing) return Promise.resolve(true);
	return new Promise((resolve) => {
		let frame = 0;
		const finish = (completed: boolean) => {
			cancelAnimationFrame(frame);
			view.dom.removeEventListener("compositionend", ended);
			signal.removeEventListener("abort", aborted);
			resolve(completed);
		};
		const aborted = () => finish(false);
		const ended = () => {
			// Allow the native final input and the engine's DOM observer to apply.
			frame = requestAnimationFrame(() => {
				frame = requestAnimationFrame(() => finish(true));
			});
		};
		view.dom.addEventListener("compositionend", ended, { once: true });
		signal.addEventListener("abort", aborted, { once: true });
		view.dom.blur();
	});
}
