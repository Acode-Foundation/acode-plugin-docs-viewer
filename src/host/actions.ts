import { useLayoutEffect, useRef } from "react";
import { useHost } from "./WorkspaceContext";
import type {
	ActionRegistration,
	DocumentActions,
	ToolbarActions,
} from "./types";

export const actionLabels = {
	haptic: "Haptic feedback",
	"duplicate-object": "Duplicate object",
	underline: "Underline",
	strikethrough: "Strikethrough",
	"font-family": "Font family",
	"text-highlight": "Text highlight",
	"align-left": "Align left",
	"align-center": "Align center",
	"align-right": "Align right",
	"align-justify": "Justify",
	open: "Open document",
	"new-pdf": "New PDF",
	save: "Save",
	"save-as": "Save As",
	undo: "Undo",
	redo: "Redo",
	find: "Find",
	"find-next": "Find next",
	"find-previous": "Find previous",
	previous: "Previous page",
	next: "Next page",
	"go-to": "Go to page or cell",
	"zoom-in": "Zoom in",
	"zoom-out": "Zoom out",
	"fit-width": "Fit width",
	select: "Select annotations",
	highlight: "Highlight",
	pen: "Draw",
	text: "Add text",
	signature: "Add signature",
	image: "Add image",
	"tool-settings": "Annotation settings",
	"annotation-color": "Annotation color",
	"edit-annotation": "Edit selected annotation",
	"duplicate-annotation": "Duplicate selected annotation",
	"delete-annotation": "Delete selected annotation",
	"delete-object": "Delete selected object",
	"organize-pages": "Organize pages",
	"blank-page": "Add blank page",
	"merge-pdf": "Add PDF pages",
	"image-pages": "Add image pages",
	"rotate-left": "Rotate page left",
	"rotate-right": "Rotate page right",
	"delete-page": "Delete page",
	preview: "Preview document",
	"edit-text": "Edit document text",
	"replace-text": "Edit selected text",
	"text-color": "Text color",
	format: "Format selected text",
	bold: "Bold",
	italic: "Italic",
	"object-layout": "Object placement",
	"bullet-list": "Toggle bullet list",
	"numbered-list": "Toggle numbered list",
	"insert-table": "Insert table",
	"page-break": "Insert page break",
	comment: "Edit comment",
	"edit-cell": "Edit cell",
	"clear-cell": "Clear cell",
	"select-sheet": "Select worksheet",
	"insert-shape": "Insert shape",
	"object-order": "Object layer order",
	"object-geometry": "Object size and rotation",
	"add-slide": "Add slide",
	"duplicate-slide": "Duplicate slide",
	"move-slide": "Move slide",
	"select-slide": "Select slide structure",
	"speaker-notes": "Speaker notes",
	"merge-cells": "Merge cells",
	"unmerge-cells": "Unmerge cells",
	"insert-row": "Insert rows",
	"insert-column": "Insert columns",
	"add-sheet": "Add worksheet",
	"rename-sheet": "Rename worksheet",
	"move-sheet": "Move worksheet",
	"select-structure": "Select worksheet structure",
	"number-format": "Number format",
	"fill-color": "Fill color",
	"document-info": "Document information",
	cancel: "Cancel document operation",
} as const;

/** Internal signals that must not appear in Acode's command palette. */
export const internalActions = new Set<string>(["haptic"]);
export type ActionId = keyof typeof actionLabels;
export function useActions(
	actions: DocumentActions,
	toolbar: ToolbarActions = {},
	active = true,
) {
	const host = useHost();
	const latest = useRef(actions);
	latest.current = actions;
	const latestToolbar = useRef(toolbar);
	latestToolbar.current = toolbar;
	const registration = useRef<ActionRegistration>(undefined);
	const keys = active ? Object.keys(actions).sort().join(",") : "";
	useLayoutEffect(() => {
		const handle = host.registerActions(
			Object.fromEntries(
				keys
					.split(",")
					.filter(Boolean)
					.map((key) => [key, () => latest.current[key as ActionId]?.()]),
			),
			latestToolbar.current,
		);
		registration.current = handle;
		return () => handle.dispose();
	}, [host, keys]);
	useLayoutEffect(() => registration.current?.updateToolbar(toolbar));
}

/** Save always sees the latest revision, protection and destination callback. */
export function useSaveAction(save: (saveAs: boolean) => Promise<boolean>) {
	const host = useHost();
	const latest = useRef(save);
	latest.current = save;
	useLayoutEffect(
		() => host.registerSave((saveAs) => latest.current(saveAs)),
		[host],
	);
}
export { shortcutAction } from "./shortcut";
