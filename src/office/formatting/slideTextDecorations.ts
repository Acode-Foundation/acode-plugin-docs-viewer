interface Decorations {
	underline?: boolean;
	strikethrough?: boolean;
	highlight?: string;
}

export default function applySlideTextDecorations(
	marks: Decorations,
	node: HTMLElement,
) {
	const style = node.style;
	const decoration = `${style.textDecorationLine} ${style.textDecoration}`;
	if (decoration.trim() === "none") {
		marks.underline = false;
		marks.strikethrough = false;
	}
	if (node.tagName === "U" || decoration.includes("underline"))
		marks.underline = true;
	if (decoration.includes("line-through")) marks.strikethrough = true;
	if (!style.backgroundColor) return;
	const channels = style.backgroundColor.match(/\d+/g);
	if (channels?.length === 3)
		marks.highlight = channels
			.map((value) => Number(value).toString(16).padStart(2, "0"))
			.join("");
	else if (/^#[a-f\d]{6}$/i.test(style.backgroundColor))
		marks.highlight = style.backgroundColor.slice(1);
}

/** pptxtojson emits underline and strikethrough as separate declarations; the later one wins in CSS. */
export function mergeSlideTextDecorations(html: string) {
	return html.replace(
		/text-decoration:\s*([a-z-]+)\s*;\s*text-decoration-line:\s*([a-z-]+)\s*;/gi,
		"text-decoration-line: $1 $2;",
	);
}
