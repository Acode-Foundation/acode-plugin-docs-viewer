import type { Selection } from "prosemirror-state";
import type { WordEditor } from "./wordSurface";

const preservedSelectionPlugin = (editor: WordEditor) =>
	editor.state.plugins.find((entry) =>
		(entry.spec.key as unknown as { key?: string })?.key?.startsWith(
			"CustomSelection$",
		),
	);

export function hasPreservedWordObject(editor: WordEditor) {
	const saved = preservedSelectionPlugin(editor)?.getState(
		editor.state,
	)?.preservedSelection;
	const options = editor.options as typeof editor.options & {
		lastSelection?: Selection;
		preservedSelection?: Selection;
	};
	return [saved, options?.lastSelection, options?.preservedSelection].some(
		(selection) => ["node", "cell"].includes(selection?.toJSON().type),
	);
}

/** Update the pinned engine's live and preserved selections together, without a document edit. */
export function replaceWordSelection(editor: WordEditor, selection: Selection) {
	const tr = editor.state.tr.setSelection(selection);
	const plugin = preservedSelectionPlugin(editor);
	if (plugin?.spec.key)
		tr.setMeta(plugin.spec.key, {
			focused: false,
			preservedSelection: null,
			showVisualSelection: false,
			skipFocusReset: false,
		});
	editor.setOptions?.({
		preservedSelection: null,
		lastSelection: null,
	} as Partial<typeof editor.options>);
	editor.dispatch(tr);
}

/** Get the UMD engine's own Selection registry, including its custom selections.
 * TextSelection/NodeSelection override fromJSON and cannot deserialize each other.
 */
export function wordSelectionClass(selection: Selection): typeof Selection {
	let type = selection.constructor;
	while (type && !Object.prototype.hasOwnProperty.call(type, "jsonID"))
		type = Object.getPrototypeOf(type);
	if (!type) throw Error("The document selection is unavailable.");
	return type as typeof Selection;
}
