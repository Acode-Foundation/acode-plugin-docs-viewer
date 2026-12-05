import type { PdfEditorTool } from "types/pdf";

export const PDF_TOOL_HINTS: Partial<Record<PdfEditorTool, string>> = {
	select: "Select: tap an annotation to edit or delete.",
	highlight: "Highlight text: drag across selectable PDF text.",
	pen: "Pen: draw directly on the page.",
	text: "Text: tap where you want to add text.",
};

export const PDF_EMPTY_HIGHLIGHT_HINT =
	"No text selected. Drag across PDF text; scanned pages cannot be highlighted.";
