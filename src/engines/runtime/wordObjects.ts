import type { SuperDoc } from "superdoc";
import { closeHistory } from "prosemirror-history";
import { syncImageDrawing } from "./wordImageDrawing";
import { wordSelectionClass } from "./wordSelection";

type WordEditor = NonNullable<SuperDoc["activeEditor"]>;

export function selectedWordImage(editor: WordEditor | null | undefined) {
	const selection = editor?.state.selection;
	if (selection?.toJSON().type !== "node") return;
	const node = editor!.state.doc.nodeAt(selection.from);
	if (node?.type.name === "image") return { node, pos: selection.from };
}

export function imagePlacement(attrs?: Record<string, any>) {
	const wrap = attrs?.wrap;
	if (!wrap || wrap.type === "Inline") return "inline";
	if (wrap.type === "None")
		return (wrap.attrs?.behindDoc ?? attrs?.anchorData?.behindDoc)
			? "behind"
			: "front";
	return wrap.type === "TopAndBottom" ? "top-bottom" : "square";
}

export function setImagePlacement(editor: WordEditor, placement: string) {
	const image = selectedWordImage(editor);
	if (!image || imagePlacement(image.node.attrs) === placement) return;
	const types: Record<string, "Inline" | "Square" | "TopAndBottom" | "None"> = {
		inline: "Inline",
		square: "Square",
		"top-bottom": "TopAndBottom",
		behind: "None",
		front: "None",
	};
	if (!types[placement]) throw Error("Unsupported image placement.");
	editor.dispatch(closeHistory(editor.state.tr));
	const inline = placement === "inline";
	const changes = {
		wrap: {
			type: types[placement],
			attrs:
				placement === "behind" || placement === "front"
					? { behindDoc: placement === "behind" }
					: {},
		},
		isAnchor: !inline,
		anchorData: inline
			? null
			: {
					hRelativeFrom: "column",
					vRelativeFrom: "paragraph",
					...image.node.attrs.anchorData,
					behindDoc: placement === "behind",
				},
		...(inline ? { marginOffset: null, relativeHeight: null } : {}),
	};
	if (
		!editor.commands.updateAttributes("image", {
			...changes,
			...syncImageDrawing(image.node.attrs, changes),
		})
	)
		throw Error("This image placement cannot be changed.");
	restoreImageSelection(editor, image.pos);
	editor.dispatch(closeHistory(editor.state.tr));
}

/** One engine transaction, preserving the image identity and its complete content. */
export function moveInlineImage(editor: WordEditor, target: number) {
	const image = selectedWordImage(editor);
	if (
		!image ||
		!Number.isInteger(target) ||
		target < 0 ||
		target > editor.state.doc.content.size ||
		(target >= image.pos && target <= image.pos + image.node.nodeSize)
	)
		return;
	if (!editor.state.doc.resolve(target).parent.inlineContent) return;
	const tr = editor.state.tr.delete(image.pos, image.pos + image.node.nodeSize);
	const at = tr.mapping.map(target);
	tr.insert(at, image.node);
	const Selection = wordSelectionClass(editor.state.selection);
	tr.setSelection(Selection.fromJSON(tr.doc, { type: "node", anchor: at }));
	editor.dispatch(closeHistory(tr));
	editor.dispatch(closeHistory(editor.state.tr));
}

/** Text ranges and partial cell selections are never treated as removable objects. */
export function selectedWordObject(
	editor: WordEditor | null | undefined,
): "node" | "table" | undefined {
	const selection = editor?.state.selection;
	if (!selection) return;
	const json = selection.toJSON();
	if (json.type === "node") {
		const node = editor!.state.doc.nodeAt(selection.from);
		if (node && ["image", "table"].includes(node.type.name)) return "node";
	}
	if (json.type !== "cell") return;
	const position = selection.ranges[0].$from;
	for (let depth = position.depth; depth > 0; depth--) {
		const table = position.node(depth);
		if (table.type.name !== "table") continue;
		let cells = 0;
		table.descendants((node) => {
			if (node.type.name === "table") return false;
			if (["tableCell", "tableHeader"].includes(node.type.name)) cells++;
		});
		if (cells && cells === selection.ranges.length) return "table";
		return;
	}
}

/** Corner-anchored visual preview. Inline commits retain their document position. */
export function imageResize(
	rect: { left: number; top: number; width: number; height: number },
	handle: string,
	dx: number,
	dy: number,
	zoom: number,
) {
	const horizontal = dx * (handle.endsWith("w") ? -1 : 1);
	const vertical = dy * (handle.startsWith("n") ? -1 : 1);
	const delta =
		(horizontal * rect.width + vertical * rect.height) /
		(rect.width ** 2 + rect.height ** 2);
	const ratio = Math.max(
		(16 * zoom) / Math.min(rect.width, rect.height),
		Math.min(10, 1 + delta),
	);
	const width = rect.width * ratio,
		height = rect.height * ratio;
	return {
		width,
		height,
		left: rect.left + (handle.endsWith("w") ? rect.width - width : 0),
		top: rect.top + (handle.startsWith("n") ? rect.height - height : 0),
	};
}

/** Geometry is applied atomically, including an opposite-corner anchor on floating images. */
export function transformWordImage(
	editor: WordEditor,
	size: { width: number; height: number } | undefined,
	position: { left: number; top: number } | undefined,
) {
	const image = selectedWordImage(editor);
	if (!image) return;
	if (
		size &&
		![size.width, size.height].every((n) => Number.isFinite(n) && n > 0)
	)
		throw Error("Invalid image size.");
	if (position && ![position.left, position.top].every(Number.isFinite))
		throw Error("Invalid image position.");
	const attrs = {
		...(size ? { size: { ...image.node.attrs.size, ...size } } : {}),
		...(position
			? {
					anchorData: {
						...image.node.attrs.anchorData,
						hRelativeFrom: "page",
						vRelativeFrom: "page",
						alignH: null,
						alignV: null,
					},
					marginOffset: {
						...image.node.attrs.marginOffset,
						horizontal: position.left,
						top: position.top,
					},
				}
			: {}),
	};
	editor.dispatch(closeHistory(editor.state.tr));
	if (
		!editor.commands.updateAttributes("image", {
			...attrs,
			...syncImageDrawing(image.node.attrs, attrs),
		})
	)
		throw Error("This image cannot be changed.");
	restoreImageSelection(editor, image.pos);
	editor.dispatch(closeHistory(editor.state.tr));
}

function restoreImageSelection(editor: WordEditor, pos: number) {
	const Selection = wordSelectionClass(editor.state.selection);
	editor.dispatch(
		editor.state.tr.setSelection(
			Selection.fromJSON(editor.state.doc, { type: "node", anchor: pos }),
		),
	);
}
