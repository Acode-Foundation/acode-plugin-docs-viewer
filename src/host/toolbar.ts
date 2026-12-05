import {
	extraFormattingTools,
	extraObjectTools,
} from "../office/formatting/formattingTools";
import type { ToolbarActions, ToolbarItem } from "./types";

const tools = {
	...extraFormattingTools,
	...extraObjectTools,
	undo: { group: "format", label: "Undo", icon: "undo", order: -2 },
	redo: { group: "format", label: "Redo", icon: "redo", order: -1 },
	select: { group: "format", label: "Select", icon: "select", order: 0 },
	highlight: {
		group: "format",
		label: "Highlight",
		icon: "highlight",
		order: 1,
	},
	pen: { group: "format", label: "Draw", icon: "pen", order: 2 },
	text: { group: "insert", label: "Text", icon: "text", order: 15 },
	signature: {
		group: "insert",
		label: "Signature",
		icon: "signature",
		order: 16,
	},
	image: { group: "insert", label: "Image", icon: "image", order: 17 },
	"edit-cell": { group: "format", label: "Edit cell", icon: "edit", order: 0 },
	"clear-cell": {
		group: "format",
		label: "Clear contents",
		icon: "eraser",
		order: 12,
	},
	"insert-shape": {
		group: "insert",
		label: "Shape",
		icon: "shapes",
		order: 17,
	},
	"object-order": {
		group: "document",
		label: "Layer order",
		icon: "layers",
		order: 18,
	},
	"object-geometry": {
		group: "document",
		label: "Size and rotation",
		icon: "move",
		order: 19,
	},
	"add-slide": {
		group: "document",
		label: "Add slide",
		icon: "file-plus",
		order: 22,
	},
	"duplicate-slide": {
		group: "document",
		label: "Duplicate slide",
		icon: "duplicate",
		order: 23,
	},
	"move-slide": {
		group: "document",
		label: "Organize slides",
		icon: "pages",
		order: 24,
	},
	"select-slide": {
		group: "document",
		label: "Select slide",
		icon: "presentation",
		order: 25,
	},
	"speaker-notes": {
		label: "Speaker notes",
		icon: "notes",
		order: -3,
		group: "document",
	},
	"merge-cells": {
		group: "insert",
		label: "Merge cells",
		icon: "merge",
		order: 13,
	},
	"unmerge-cells": {
		group: "insert",
		label: "Unmerge cells",
		icon: "unmerge",
		order: 14,
	},
	"insert-row": {
		group: "insert",
		label: "Insert rows",
		icon: "rows",
		order: 17,
	},
	"insert-column": {
		group: "insert",
		label: "Insert columns",
		icon: "columns",
		order: 18,
	},
	"add-sheet": {
		group: "document",
		label: "Add worksheet",
		icon: "file-plus",
		order: 22,
	},
	"rename-sheet": {
		group: "document",
		label: "Rename worksheet",
		icon: "edit",
		order: 23,
	},
	"move-sheet": {
		group: "document",
		label: "Move worksheet",
		icon: "move",
		order: 24,
	},
	"select-structure": {
		group: "document",
		label: "Select structure",
		icon: "table",
		order: 25,
	},
	"number-format": {
		group: "format",
		label: "Number format",
		icon: "number",
		order: 11,
	},
	"fill-color": {
		group: "format",
		label: "Fill color",
		icon: "fill",
		order: 12,
	},
	format: { group: "format", label: "Format", icon: "format", order: 10 },
	bold: { group: "format", label: "Bold", icon: "bold", order: 0 },
	italic: { group: "format", label: "Italic", icon: "italic", order: 1 },
	"object-layout": {
		label: "Object placement",
		icon: "wrap",
		order: 2,
		placement: "trailing",
	},
	"bullet-list": { group: "format", label: "Bullets", icon: "list", order: 13 },
	"numbered-list": {
		group: "format",
		label: "Numbering",
		icon: "list-ordered",
		order: 14,
	},
	"insert-table": { group: "insert", label: "Table", icon: "table", order: 15 },
	"page-break": {
		group: "insert",
		label: "Page break",
		icon: "page-break",
		order: 16,
	},
	"text-color": {
		group: "format",
		label: "Text color",
		icon: "text-color",
		order: 11,
	},
	comment: {
		group: "format",
		label: "Add comment",
		icon: "comment",
		order: 12,
	},
	"annotation-color": {
		group: "format",
		label: "Color",
		icon: "color",
		order: 10,
	},
	"tool-settings": {
		group: "format",
		label: "Settings",
		icon: "settings",
		order: 11,
	},
	"edit-annotation": {
		group: "format",
		label: "Edit",
		icon: "edit",
		order: 12,
	},
	"duplicate-annotation": {
		group: "format",
		label: "Duplicate",
		icon: "duplicate",
		order: 13,
	},
	"delete-annotation": {
		placement: "trailing",
		label: "Delete",
		icon: "trash",
		order: 14,
		tone: "danger",
	},
	"delete-object": {
		placement: "trailing",
		label: "Delete object",
		icon: "trash",
		order: 18,
		tone: "danger",
	},
	"organize-pages": {
		group: "document",
		label: "Pages",
		icon: "pages",
		order: 20,
	},
	find: { label: "Find", icon: "search", order: 30 },
	previous: { label: "Previous", icon: "chevron-left", order: 40 },
	"go-to": { group: "document", label: "Go to", icon: "pages", order: 41 },
	next: { label: "Next", icon: "chevron-right", order: 42 },
	"zoom-out": { label: "Zoom out", icon: "zoom-out", order: 50 },
	"zoom-in": { label: "Zoom in", icon: "zoom-in", order: 51 },
	cancel: { label: "Cancel", icon: "close", order: 60 },
} satisfies ToolbarActions;
export const toolbarIds = Object.keys(tools) as (keyof typeof tools)[];

/** Controllers supply availability; shared presentation keeps every format consistent. */
export function toolbar(
	states: Partial<Record<keyof typeof tools, Partial<ToolbarItem>>>,
	disabled = false,
): ToolbarActions {
	return Object.fromEntries(
		(Object.keys(states) as (keyof typeof tools)[]).map((id) => [
			id,
			{
				...tools[id],
				...states[id],
				disabled: disabled || !!states[id]?.disabled,
			},
		]),
	);
}
