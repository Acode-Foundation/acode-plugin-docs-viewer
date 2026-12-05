import type { SuperDoc } from "superdoc";
import { installPinchZoom } from "../../viewport/pinch";
import { wordSelectionClass } from "./wordSelection";

/** Match the engine's zoom geometry for every painted layer, without relayout per frame. */
export function installWordZoom(
	editor: SuperDoc,
	viewport: HTMLElement,
	getRevision: () => number,
) {
	let closed = false,
		liveScale: number | undefined;
	let gestureRevision = getRevision();
	const win = viewport.ownerDocument.defaultView!;
	const waitForPaint = (signal: AbortSignal) =>
		new Promise<void>((resolve) => {
			let frame = 0;
			const finish = () => {
				win.cancelAnimationFrame(frame);
				signal.removeEventListener("abort", finish);
				resolve();
			};
			if (closed || signal.aborted) return finish();
			signal.addEventListener("abort", finish, { once: true });
			// layoutUpdated fires before SuperDoc schedules its selection-overlay render.
			frame = win.requestAnimationFrame(() => {
				frame = win.requestAnimationFrame(finish);
			});
		});
	const owner = editor.activeEditor?.presentationEditor;
	const presentation = () => owner;
	const committed = () => editor.getZoomState().value / 100;
	const remove = installPinchZoom({
		viewport,
		surface: () => viewport.querySelector(".presentation-editor__pages"),
		getScale: () => liveScale ?? committed(),
		captureInput: () => {
			const active = owner?.getActiveEditor?.() || editor.activeEditor;
			const selection = active?.state.selection.toJSON();
			const revision = getRevision();
			gestureRevision = revision;
			const focusTarget = viewport.ownerDocument
				.activeElement as HTMLElement | null;
			const focused = active?.view?.dom.contains(
				viewport.ownerDocument.activeElement,
			);
			return () => {
				if (
					closed ||
					!active?.view ||
					!selection ||
					revision !== getRevision() ||
					(owner?.getActiveEditor?.() || editor.activeEditor) !== active
				)
					return;
				if (
					JSON.stringify(active.state.selection.toJSON()) !==
					JSON.stringify(selection)
				) {
					const Selection = wordSelectionClass(active.state.selection);
					active.view.dispatch(
						active.state.tr.setSelection(
							Selection.fromJSON(active.state.doc, selection),
						),
					);
				}
				if (!focused) {
					(viewport.ownerDocument.activeElement as HTMLElement | null)?.blur();
					if (focusTarget?.matches("[data-editor-ui-surface]"))
						focusTarget.focus({ preventScroll: true });
				}
			};
		},
		setScale: (scale) => {
			const pages = viewport.querySelector<HTMLElement>(
				".presentation-editor__pages",
			);
			const surface = pages?.parentElement;
			if (!pages || !surface) return;
			liveScale = scale;
			// The caret/highlights are siblings of the pages, not their children.
			for (const layer of [pages, presentation()?.overlayElement]) {
				if (!layer) continue;
				layer.style.transformOrigin = "top left";
				layer.style.transform = `scale(${scale})`;
			}
			pages.style.marginBottom = `${pages.offsetHeight * (scale - 1)}px`;
			surface.style.width =
				surface.style.minWidth = `${pages.offsetWidth * scale}px`;
			surface.style.minHeight = `${pages.offsetHeight * scale}px`;
		},
		commitScale: (scale, signal) =>
			new Promise<void>((resolve, reject) => {
				const engine = presentation();
				if (!engine || closed || signal.aborted) {
					resolve();
					return;
				}
				if (gestureRevision !== getRevision()) {
					liveScale = undefined;
					editor.setZoom(committed() * 100);
					reject(
						new DOMException("Document changed during zoom", "AbortError"),
					);
					return;
				}
				let timer: ReturnType<typeof setTimeout>;
				let finished = false;
				const revision = getRevision();
				const finish = (error?: unknown) => {
					if (finished) return;
					finished = true;
					clearTimeout(timer);
					engine.off("layoutUpdated", done);
					engine.off("layoutError", fail);
					signal.removeEventListener("abort", cancel);
					if (!signal.aborted) liveScale = undefined;
					if (revision !== getRevision())
						error = new DOMException(
							"Document changed during zoom",
							"AbortError",
						);
					error ? reject(error) : resolve();
				};
				const done = () => {
					if (Math.abs(committed() - scale) > 0.0001) return;
					void waitForPaint(signal).then(() => finish());
				};
				const cancel = () => finish();
				const fail = () =>
					finish(Error("Word could not update its zoom layout."));
				engine.on("layoutUpdated", done);
				engine.on("layoutError", fail);
				signal.addEventListener("abort", cancel, { once: true });
				timer = setTimeout(fail, 10000);
				try {
					if (
						Math.abs(committed() - scale) < 0.0001 ||
						revision !== getRevision()
					)
						done();
					else editor.setZoom(scale * 100);
				} catch (error) {
					finish(error);
				}
			}),
		afterCommit: waitForPaint,
	});
	return () => {
		closed = true;
		remove();
	};
}
