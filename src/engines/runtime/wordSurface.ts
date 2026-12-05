import type { SuperDoc } from "superdoc";

export type WordEditor = NonNullable<SuperDoc["activeEditor"]>;

/** Keep the owning presentation stable while its body/header editor changes. */
export function wordSurface(body: WordEditor, changed: () => void) {
	const presentation = body.presentationEditor;
	let current = body,
		version = 0;
	const getEditor = () => presentation?.getActiveEditor?.() || body;
	const update = () => {
		const next = getEditor();
		if (next !== current) {
			current.off?.("selectionUpdate", changed);
			current = next;
			current.on?.("selectionUpdate", changed);
			version++;
		}
		changed();
	};
	current.on?.("selectionUpdate", changed);
	presentation?.on("activeSurfaceChange", update);
	let snapshot = presentation?.getHeaderFooterLayoutSnapshot?.();
	const layout = () => {
		snapshot = presentation?.getHeaderFooterLayoutSnapshot?.();
	};
	presentation?.on("layoutUpdated", layout);
	return {
		presentation,
		getEditor,
		get version() {
			return version;
		},
		/** Defer gestures that belong to a different story to the engine. */
		ownsPoint(event: MouseEvent | PointerEvent, activateBody = false) {
			const page = (event.target as Element)?.closest<HTMLElement>(
				".superdoc-page",
			);
			const binding = snapshot?.pageBindings.find(
				(entry) => entry.pageIndex === Number(page?.dataset.pageIndex),
			);
			if (!page || !binding) return true;
			const rect = page.getBoundingClientRect();
			const scale = rect.width / page.offsetWidth;
			if (!scale) return true;
			const x = (event.clientX - rect.left) / scale;
			const y = (event.clientY - rect.top) / scale;
			const region = [binding.header, binding.footer].find((entry) => {
				const r = entry?.region;
				return (
					r &&
					x >= r.localX &&
					x <= r.localX + r.width &&
					y >= r.localY &&
					y <= r.localY + r.height
				);
			});
			const story = presentation?.getActiveStoryLocator?.();
			if (!region && story && activateBody) {
				presentation?.exitActiveStorySurface();
				return true;
			}
			return region
				? !!region.refId &&
						story?.storyType === "headerFooterPart" &&
						story.refId === region.refId
				: !story;
		},
		dispose() {
			current.off?.("selectionUpdate", changed);
			presentation?.off("activeSurfaceChange", update);
			presentation?.off("layoutUpdated", layout);
		},
	};
}

/** The body's position index excludes headers; use active-surface layout coordinates there. */
export function paintedWordElement(
	editor: WordEditor,
	pos: number,
	presentation = editor.presentationEditor,
) {
	const indexed = presentation?.getElementAtPos?.(pos);
	if (indexed) return indexed;
	const rect = presentation?.coordsAtPos?.(pos);
	const doc = editor.view?.dom.ownerDocument;
	if (!rect || !doc) return null;
	// Painted headers intentionally have pointer-events:none, so elementFromPoint
	// cannot return their runs. Resolve within the active story and painted page.
	const story = presentation?.getActiveStoryLocator?.();
	if (story?.storyType !== "headerFooterPart") return null;
	const selector = `[data-sd-headerfooter-ref-id="${CSS.escape(story.refId)}"] .superdoc-text-run[data-pm-start]`;
	for (const run of doc.querySelectorAll<HTMLElement>(selector)) {
		const bounds = run.getBoundingClientRect();
		if (
			Number(run.dataset.pmStart) <= pos &&
			Number(run.dataset.pmEnd) >= pos &&
			bounds.bottom >= rect.top &&
			bounds.top <= rect.bottom
		)
			return run;
	}
	return null;
}

export function wordGeometry(
	editor: WordEditor,
	presentation = editor.presentationEditor,
) {
	return {
		coordsAtPos: (pos: number) =>
			presentation?.coordsAtPos?.(pos) ?? editor.coordsAtPos(pos),
		posAtCoords: ({ left, top }: { left: number; top: number }) => {
			if (!presentation?.hitTest) return editor.posAtCoords({ left, top });
			const hit = presentation.hitTest(left, top);
			return hit
				? { pos: hit.pos, inside: hit.pos, affinity: 0 as const }
				: null;
		},
	};
}
