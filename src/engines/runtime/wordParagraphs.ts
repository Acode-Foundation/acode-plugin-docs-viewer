import type { SuperDoc } from "superdoc";
import type { Node as PMNode } from "prosemirror-model";
import { closeHistory } from "prosemirror-history";
import { wordSelectionClass } from "./wordSelection";
import type { ParagraphCommand } from "../types";

type WordEditor = NonNullable<SuperDoc["activeEditor"]>;
export const paragraphCommands: ParagraphCommand[] = [
	"copylinesup",
	"copylinesdown",
	"movelinesup",
	"movelinesdown",
];

function rangeOf(editor: WordEditor | null | undefined) {
	const selection = editor?.state.selection;
	if (!selection || selection.toJSON().type !== "text" || !selection.$from)
		return;
	const { $from, $to } = selection;
	let paragraphDepth = $from.depth;
	while (paragraphDepth && $from.node(paragraphDepth).type.name !== "paragraph")
		paragraphDepth--;
	if (!paragraphDepth) return;
	// A selection ending at the start of the next paragraph excludes that paragraph.
	let end = $to;
	if (!$to.parentOffset && !selection.empty) {
		for (let d = $to.depth; d > 0; d--) {
			if ($to.node(d).type.name === "paragraph") {
				end = editor!.state.doc.resolve($to.before(d));
				break;
			}
			if ($to.index(d - 1) !== 0) break;
		}
	}
	const depth = paragraphDepth - 1;
	if (depth < 0 || end.depth < depth || $from.node(depth) !== end.node(depth))
		return;
	const parent = $from.node(depth),
		first = $from.index(depth);
	const last = end.index(depth) + (end.depth > depth ? 1 : 0);
	if (last <= first) return;
	for (let i = first; i < last; i++)
		if (parent.child(i).type.name !== "paragraph") return;
	return {
		first,
		last,
		parent,
		start: $from.before(paragraphDepth),
		end:
			$from.before(paragraphDepth) +
			Array.from(
				{ length: last - first },
				(_, i) => parent.child(first + i).nodeSize,
			).reduce((a, b) => a + b, 0),
	};
}

export function canRunParagraphCommand(
	editor: WordEditor | null | undefined,
	command: ParagraphCommand,
) {
	const range = rangeOf(editor);
	if (!range || editor?.view?.composing) return false;
	if (command.startsWith("copy")) return true;
	const adjacent = command.endsWith("up") ? range.first - 1 : range.last;
	return (
		adjacent >= 0 &&
		adjacent < range.parent.childCount &&
		range.parent.child(adjacent).type.name === "paragraph"
	);
}

function copyNode(node: PMNode, drawingId: () => string): PMNode {
	if (node.isText) return node;
	const attrs = { ...node.attrs };
	// Keep media relationships and style/numbering references, but never duplicate
	// the engine's node identities or OOXML paragraph identities.
	for (const key of ["sdBlockId", "sdImageId"])
		if (key in attrs) attrs[key] = crypto.randomUUID();
	for (const key of ["paraId", "textId"])
		if (key in attrs)
			attrs[key] = crypto
				.randomUUID()
				.replaceAll("-", "")
				.slice(0, 8)
				.toUpperCase();
	if ("sdBlockRev" in attrs) attrs.sdBlockRev = 0;
	// SuperDoc exports a null drawing id as "1", so allocate a real OOXML id.
	if (node.type.name === "image") {
		attrs.id = drawingId();
		// The importer retains drawing XML, which takes precedence over generated
		// attributes during export. Update only identities in that copied XML.
		if (Array.isArray(attrs.originalDrawingChildren))
			attrs.originalDrawingChildren = JSON.parse(
				JSON.stringify(attrs.originalDrawingChildren, (_key, value) =>
					value && ["wp:docPr", "pic:cNvPr"].includes(value.name)
						? { ...value, attributes: { ...value.attributes, id: attrs.id } }
						: value,
				),
			);
	}
	const children: PMNode[] = [];
	node.forEach((child) => children.push(copyNode(child, drawingId)));
	return node.type.create(attrs, children, node.marks);
}

/** One structural transaction, using this editor's schema and selection registry. */
export function runParagraphCommand(
	editor: WordEditor,
	command: ParagraphCommand,
) {
	if (!canRunParagraphCommand(editor, command)) return false;
	const range = rangeOf(editor)!;
	const { state, view } = editor;
	if (!view) return false;
	const { start, end, parent, first, last } = range;
	const up = command.endsWith("up"),
		copy = command.startsWith("copy");
	const tr = closeHistory(state.tr);
	let offset: number;
	if (copy) {
		const used = new Set<string>();
		state.doc.descendants((node) => {
			if (node.type.name === "image") used.add(String(node.attrs.id));
		});
		let next = 1;
		const drawingId = () => {
			while (used.has(String(next))) next++;
			const id = String(next++);
			used.add(id);
			return id;
		};
		const nodes = Array.from({ length: last - first }, (_, i) =>
			copyNode(parent.child(first + i), drawingId),
		);
		const destination = up ? start : end;
		tr.insert(destination, nodes);
		offset = destination - start;
	} else {
		const neighbour = parent.child(up ? first - 1 : last);
		const content = state.doc.slice(start, end).content;
		const destination = up
			? start - neighbour.nodeSize
			: end + neighbour.nodeSize;
		tr.delete(start, end);
		const mapped = tr.mapping.map(destination, up ? -1 : 1);
		tr.insert(mapped, content);
		offset = mapped - start;
	}
	const Selection = wordSelectionClass(state.selection);
	tr.setSelection(
		Selection.fromJSON(tr.doc, {
			type: "text",
			anchor: state.selection.anchor + offset,
			head: state.selection.head + offset,
		}),
	);
	view.dispatch(tr);
	// Keep subsequent typing/repeats out of this operation's undo group.
	view.dispatch(closeHistory(editor.state.tr));
	editor.presentationEditor?.scrollToPosition(editor.state.selection.head);
	return true;
}
