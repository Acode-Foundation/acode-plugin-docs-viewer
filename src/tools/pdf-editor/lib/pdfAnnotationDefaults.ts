import type {
	PdfAnnotation,
	PdfAnnotationColor,
	PdfInkAnnotation,
} from "types/pdf";

export interface PdfAnnotationDefaults {
	highlight: {
		color: PdfAnnotationColor;
	};
	ink: {
		color: PdfAnnotationColor;
		width: PdfInkAnnotation["width"];
	};
	signature: {
		color: PdfAnnotationColor;
	};
	text: {
		color: PdfAnnotationColor;
		fontSize: number;
	};
}

export type PdfConfigurableTool = "highlight" | "pen" | "text";

export const PDF_ANNOTATION_PRESETS = {
	highlight: ["#fde047", "#86efac", "#f9a8d4"],
	ink: ["#1f2937", "#2563eb", "#dc2626"],
	signature: ["#1f2937", "#2563eb"],
	text: ["#1f2937", "#2563eb", "#dc2626"],
} as const;

export default function createPdfAnnotationDefaults(): PdfAnnotationDefaults {
	return {
		highlight: { color: "#fde047" },
		ink: { color: "#2563eb", width: 4 },
		signature: { color: "#1f2937" },
		text: { color: "#1f2937", fontSize: 18 },
	};
}

export function updatePdfAnnotationDefaults(
	defaults: PdfAnnotationDefaults,
	annotation: PdfAnnotation,
): PdfAnnotationDefaults {
	switch (annotation.kind) {
		case "highlight":
			if (defaults.highlight.color === annotation.color) return defaults;
			return { ...defaults, highlight: { color: annotation.color } };
		case "ink":
			if (
				defaults.ink.color === annotation.color &&
				defaults.ink.width === annotation.width
			)
				return defaults;
			return {
				...defaults,
				ink: { color: annotation.color, width: annotation.width },
			};
		case "signature":
			if (defaults.signature.color === annotation.color) return defaults;
			return { ...defaults, signature: { color: annotation.color } };
		case "text":
			if (
				defaults.text.color === annotation.color &&
				defaults.text.fontSize === annotation.fontSize
			)
				return defaults;
			return {
				...defaults,
				text: { color: annotation.color, fontSize: annotation.fontSize },
			};
		case "image":
			return defaults;
	}
}
