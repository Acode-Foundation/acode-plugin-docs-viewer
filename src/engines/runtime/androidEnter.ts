import type { EditorView } from "prosemirror-view";

/** SuperDoc's run schema needs its keymap for Enter; Android's DOM fallback loses breaks. */
export function installAndroidEnter(
	target: Document,
	getView: () => EditorView | undefined,
	canEdit: () => boolean,
) {
	const enter = (event: KeyboardEvent) => {
		if (
			event.key !== "Enter" ||
			event.isComposing ||
			event.defaultPrevented ||
			!canEdit()
		)
			return;
		const view = getView();
		if (!view || view.composing || !view.dom.contains(event.target as Node))
			return;
		// Public ProseMirror keymap dispatch preserves lists, tables and Shift+Enter.
		if (view.someProp("handleKeyDown", (handler) => handler(view, event))) {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	};
	target.addEventListener("keydown", enter, true);
	return () => target.removeEventListener("keydown", enter, true);
}
