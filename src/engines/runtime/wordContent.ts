import equal from "fast-deep-equal";
import { toRaw } from "vue";
import type { Node as PMNode } from "prosemirror-model";
import type { WordEditor } from "./wordSurface";

type ContentNode = {
	type: string;
	text?: string;
	attrs: Record<string, unknown>;
	marks: unknown[];
	children: ContentNode[];
};
const nodes = new WeakMap<PMNode, ContentNode>();
function persistentNode(node: PMNode): ContentNode {
	const cached = nodes.get(node);
	if (cached) return cached;
	// SuperDoc increments this layout revision even when Undo restores the text.
	const { sdBlockRev: _revision, ...attrs } = node.attrs;
	const result: ContentNode = {
		type: node.type.name,
		text: node.text,
		attrs,
		marks: node.marks.map((mark) => ({
			type: mark.type.name,
			attrs: mark.attrs,
		})),
		children: [],
	};
	node.forEach((child) => result.children.push(persistentNode(child)));
	nodes.set(node, result);
	return result;
}

/** PM documents are immutable; converter story parts are copied only on content updates. */
export function wordContent(editor: WordEditor) {
	const converter = editor.converter;
	return {
		doc: persistentNode(editor.state.doc),
		parts: structuredClone({
			headers: toRaw(converter.headers),
			footers: toRaw(converter.footers),
			headerIds: toRaw(converter.headerIds),
			footerIds: toRaw(converter.footerIds),
			comments: toRaw(converter.comments),
			section: toRaw(converter.bodySectPr),
			pageStyles: toRaw(converter.pageStyles),
		}),
	};
}
export function sameWordContent(
	a: ReturnType<typeof wordContent>,
	b: ReturnType<typeof wordContent>,
) {
	return equal(a.doc, b.doc) && equal(a.parts, b.parts);
}
