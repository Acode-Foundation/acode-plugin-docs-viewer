import type { DocumentDialogs } from "../host/types";

/** Engine marks use points; computed styles use pixels. Keep comparisons unit-independent. */
export function fontSizeInPoints(value: unknown): number | null {
	if (typeof value !== "string" && typeof value !== "number") return null;
	const match = /^\s*(\d+(?:\.\d+)?)(pt|px)?\s*$/i.exec(String(value));
	if (!match) return null;
	const size = Number(match[1]) * (match[2]?.toLowerCase() === "px" ? 0.75 : 1);
	return size > 0 ? Number(size.toFixed(2)) : null;
}

const presets = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];

export async function chooseFontSize(
	dialogs: DocumentDialogs,
	selection: unknown,
	isCurrent: () => boolean,
) {
	const current = fontSizeInPoints(
		(selection as { size?: unknown } | null)?.size,
	);
	const chosen = await dialogs.select(
		"Font size",
		[
			...presets.map((size) => ({ value: String(size), text: `${size} pt` })),
			{ value: "custom", text: "Custom size…" },
		],
		current === null
			? undefined
			: presets.includes(current)
				? String(current)
				: "custom",
	);
	if (chosen === null || !isCurrent()) return null;
	const value =
		chosen === "custom"
			? await dialogs.prompt(
					"Font size (1–200 pt)",
					current === null ? "" : String(current),
					"number",
				)
			: chosen;
	if (value === null || !isCurrent()) return null;
	const size = Number(value);
	if (!value.trim() || !Number.isFinite(size) || size < 1 || size > 200)
		throw Error("Enter a font size between 1 and 200 pt.");
	return size === current ? null : { size };
}
