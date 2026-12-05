import type { ActionId } from "./actions";
export function shortcutAction(event: KeyboardEvent): ActionId | undefined {
	if (event.altKey || event.isComposing) return;
	const key = event.key.toLowerCase();
	if (event.ctrlKey || event.metaKey) {
		if (key === "s") return event.shiftKey ? "save-as" : "save";
		if (key === "z") return event.shiftKey ? "redo" : "undo";
		if (key === "y") return "redo";
		if (key === "f") return "find";
		if (key === "g") return "go-to";
		if (key === "+" || key === "=") return "zoom-in";
		if (key === "-") return "zoom-out";
		if (key === "0") return "fit-width";
	}
	if (key === "f3") return event.shiftKey ? "find-previous" : "find-next";
	const editing = event
		.composedPath()
		.some(
			(node) =>
				node instanceof HTMLElement &&
				(node.matches("input,textarea,select") || node.isContentEditable),
		);
	if (editing) return;
	if (key === "delete" || key === "backspace") return "delete-annotation";
	if (key === "pagedown") return "next";
	if (key === "pageup") return "previous";
	if (key === "escape") return "select";
}
