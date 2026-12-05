export const fontFamilies = [
	"Arial",
	"Calibri",
	"Cambria",
	"Georgia",
	"Times New Roman",
	"Courier New",
	"Verdana",
	"Noto Sans",
];

export const extraFormattingTools = {
	underline: { label: "Underline", icon: "format", group: "format", order: 2 },
	strikethrough: {
		label: "Strikethrough",
		icon: "format",
		group: "format",
		order: 3,
	},
	"font-family": {
		label: "Font family",
		icon: "format",
		group: "format",
		order: 4,
		value: "Font",
	},
	"text-highlight": {
		label: "Text highlight",
		icon: "fill",
		group: "format",
		order: 12,
	},
	"align-left": {
		label: "Align left",
		icon: "format",
		group: "format",
		order: 20,
	},
	"align-center": {
		label: "Align center",
		icon: "format",
		group: "format",
		order: 21,
	},
	"align-right": {
		label: "Align right",
		icon: "format",
		group: "format",
		order: 22,
	},
	"align-justify": {
		label: "Justify",
		icon: "format",
		group: "format",
		order: 23,
	},
} as const;

export type ExtraFormattingAction = keyof typeof extraFormattingTools;

export const extraObjectTools = {
	"duplicate-object": {
		label: "Duplicate object",
		icon: "duplicate",
		placement: "trailing",
		order: 17,
	},
} as const;

export function extraFormattingCapabilities(
	enabled: boolean,
	style: Record<string, unknown>,
) {
	return Object.fromEntries(
		(Object.keys(extraFormattingTools) as ExtraFormattingAction[]).map((id) => [
			id,
			{
				enabled,
				...(["underline", "strikethrough"].includes(id)
					? { selected: style[id] === null ? "mixed" : Boolean(style[id]) }
					: {}),
				...(id.startsWith("align-")
					? { selected: style.alignment === id.slice(6) }
					: {}),
			},
		]),
	);
}
