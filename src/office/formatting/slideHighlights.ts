import { children, descendants, first } from "../ooxml";

export default function restoreSlideHighlights(html: string, shape: Element) {
	const template = document.createElement("template");
	template.innerHTML = html;
	const text = (template.content.textContent || "").replace(/\u00a0/g, " ");
	const ranges: Array<{ start: number; end: number; color: string }> = [];
	let cursor = 0;
	for (const run of descendants(shape, "r")) {
		const value = first(run, "t")?.textContent || "";
		const start = text.indexOf(value.replace(/\u00a0/g, " "), cursor);
		if (start < 0 || !value) continue;
		cursor = start + value.length;
		const highlight = children(first(run, "rPr"), "highlight")[0];
		const color = first(highlight, "srgbClr")?.getAttribute("val");
		if (color && /^[a-f\d]{6}$/i.test(color))
			ranges.push({ start, end: cursor, color: `#${color}` });
	}
	if (!ranges.length) return html;
	const walker = document.createTreeWalker(
		template.content,
		NodeFilter.SHOW_TEXT,
	);
	const nodes: Text[] = [];
	while (walker.nextNode()) nodes.push(walker.currentNode as Text);
	let offset = 0;
	for (const node of nodes) {
		const value = node.data;
		const colors = ranges.filter(
			(range) => range.start < offset + value.length && range.end > offset,
		);
		if (colors.length) {
			const fragment = document.createDocumentFragment();
			let cursor = 0;
			for (const range of colors) {
				const start = Math.max(cursor, range.start - offset),
					end = Math.min(value.length, range.end - offset);
				fragment.append(value.slice(cursor, start));
				const span = document.createElement("span");
				span.style.backgroundColor = range.color;
				span.textContent = value.slice(start, end);
				fragment.append(span);
				cursor = end;
			}
			fragment.append(value.slice(cursor));
			node.replaceWith(fragment);
		}
		offset += value.length;
	}
	return template.innerHTML;
}
