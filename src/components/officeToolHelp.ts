import type { ToolbarEntry } from "../host/types";

const descriptions: Record<string, string> = {
	bold: "Make the selected text bold.",
	italic: "Italicize the selected text.",
	underline: "Underline the selected text.",
	strikethrough: "Draw a line through the selected text.",
	"font-family": "Choose a font for the selected text.",
	format: "Change formatting for the current selection.",
	"text-color": "Choose the color of the selected text.",
	"text-highlight": "Choose a highlight color behind the selected text.",
	"align-left": "Align text to the left.",
	"align-center": "Center the text.",
	"align-right": "Align text to the right.",
	"align-justify": "Align text evenly with both margins.",
	"bullet-list": "Create or remove a bulleted list.",
	"numbered-list": "Create or remove a numbered list.",
	"insert-table": "Insert a table with rows and columns.",
	"page-break": "Start the next content on a new page.",
	image: "Insert an image from your device.",
	text: "Insert a text box.",
	comment: "Add a comment to the selection.",
	"object-layout": "Choose how text flows around the selected image.",
	"duplicate-object": "Create an editable copy of the selected object.",
	"object-order":
		"Move the selected object in front of or behind other objects.",
	"object-geometry":
		"Change the size, position, or rotation of the selected object.",
	"insert-shape": "Insert a shape into the slide.",
	"add-slide": "Add a new slide to the presentation.",
	"duplicate-slide": "Create a copy of the current slide.",
	"move-slide": "Reorder the slides in the presentation.",
	"select-slide": "Choose a slide to edit.",
	"speaker-notes": "View or edit notes for the current slide.",
	"go-to": "Jump to a cell by its address, such as A1.",
	"edit-cell": "Edit the value or formula in the selected cell.",
	"clear-cell": "Clear the contents of the selected cells.",
	"fill-color": "Choose a fill or background color for the selection.",
	"number-format": "Choose how numbers, dates, or currencies are displayed.",
	"wrap-text": "Show long cell text on multiple lines.",
	"merge-cells": "Combine the selected cells into one cell.",
	"unmerge-cells": "Separate the selected merged cells.",
	"insert-row": "Insert rows into the worksheet.",
	"insert-column": "Insert columns into the worksheet.",
	"add-sheet": "Add a worksheet to the workbook.",
	"rename-sheet": "Change the name of the current worksheet.",
	"move-sheet": "Reorder the worksheets in the workbook.",
	"select-structure": "Select cells, rows, or columns to format together.",
};

export default function officeToolHelp(
	item: Pick<ToolbarEntry, "id" | "label" | "value">,
) {
	const label = officeToolLabel(item);
	const description =
		label === "Font size" ? "Choose the text size." : descriptions[item.id];
	const help = description ? `${label}: ${description}` : label;
	return item.value === undefined ? help : `${help} Current: ${item.value}.`;
}

export function officeToolLabel(item: Pick<ToolbarEntry, "label" | "value">) {
	return item.value !== undefined && item.label.startsWith("Font size")
		? "Font size"
		: item.label;
}
