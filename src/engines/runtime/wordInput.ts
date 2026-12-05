import type { SuperDoc } from "superdoc";
import { wordSelectionClass } from "./wordSelection";
import type { EditorInput, EditorKey } from "../types";
import { runParagraphCommand } from "./wordParagraphs";

type WordEditor = NonNullable<SuperDoc["activeEditor"]>;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const words = new Intl.Segmenter(undefined, { granularity: "word" });

/** Keymaps own structural edits; layout coordinates own painted-page navigation. */
export function createWordInput(
	getEditor: () => WordEditor | null,
	canEdit: () => boolean,
	getGeometry: () => Pick<
		WordEditor,
		"coordsAtPos" | "posAtCoords"
	> | null = getEditor,
) {
	let preferredX: number | undefined;
	function adjacent(
		editor: WordEditor,
		position: number,
		direction: number,
		word = false,
	) {
		const doc = editor.state.doc,
			resolved = doc.resolve(position);
		const node = direction < 0 ? resolved.nodeBefore : resolved.nodeAfter;
		let distance = 1;
		if (node?.isText && node.text) {
			const segments = [...(word ? words : graphemes).segment(node.text)];
			if (direction < 0) {
				let i = segments.length - 1;
				if (word) while (i > 0 && !segments[i].segment.trim()) i--;
				distance = node.text.length - segments[i].index;
			} else {
				let i = 0;
				if (word)
					while (i < segments.length - 1 && !segments[i].segment.trim()) i++;
				distance = segments[i].index + segments[i].segment.length;
			}
		}
		// Use this engine's Selection class: a separately bundled PM history/schema
		// must not be mixed with the UMD engine's plugin instances.
		const Selection = wordSelectionClass(editor.state.selection);
		for (
			let p = position + direction * distance;
			p >= 0 && p <= doc.content.size;
			p += direction
		) {
			const next = Selection.near(doc.resolve(p), direction).head;
			if (next !== position) return next;
		}
		return position;
	}
	function navigate(editor: WordEditor, key: EditorKey) {
		const Selection = wordSelectionClass(editor.state.selection);
		const selection = editor.state.selection,
			{ head, anchor } = selection;
		const backwards = ["ArrowLeft", "ArrowUp", "Home", "PageUp"].includes(
			key.key,
		);
		const direction = backwards ? -1 : 1;
		const modifier = key.ctrlKey || key.metaKey;
		let position = head;
		if (key.key === "ArrowLeft" || key.key === "ArrowRight") {
			preferredX = undefined;
			position =
				!key.shiftKey && !selection.empty
					? backwards
						? selection.from
						: selection.to
					: adjacent(editor, head, direction, !!(modifier || key.altKey));
		} else if (modifier && (key.key === "Home" || key.key === "End")) {
			position = Selection.near(
				editor.state.doc.resolve(backwards ? 0 : editor.state.doc.content.size),
				direction,
			).head;
		} else {
			const rect = getGeometry()?.coordsAtPos(head);
			if (!rect) return;
			const viewport = document.querySelector<HTMLElement>(
				".super-editor-container.contained",
			);
			let x = preferredX ?? rect.left,
				y = (rect.top + rect.bottom) / 2;
			const height = Math.max(4, rect.bottom - rect.top);
			if (key.key === "Home" || key.key === "End") {
				const page = document
					.querySelector(".presentation-editor__pages")
					?.getBoundingClientRect();
				x = backwards ? (page?.left ?? 0) + 1 : (page?.right ?? innerWidth) - 1;
				preferredX = undefined;
			} else {
				preferredX = x;
				y +=
					direction *
					(key.key.startsWith("Page")
						? (viewport?.clientHeight || innerHeight) * 0.8
						: height * 1.2);
			}
			for (let i = 0; i < 80; i++) {
				const hit = getGeometry()?.posAtCoords({ left: x, top: y });
				if (hit && hit.pos !== head) {
					position = hit.pos;
					break;
				}
				if (key.key === "Home" || key.key === "End") break;
				y += direction * height;
			}
		}
		// The engine's setTextSelection command sorts endpoints and loses the
		// anchor of backward selections. Preserve direction with its PM Selection.
		const textPosition = (pos: number) => {
			const resolved = editor.state.doc.resolve(pos);
			return resolved.parent.inlineContent
				? pos
				: Selection.near(resolved, direction).head;
		};
		position = textPosition(position);
		editor.view?.dispatch(
			editor.state.tr.setSelection(
				Selection.fromJSON(editor.state.doc, {
					type: "text",
					anchor: key.shiftKey ? textPosition(anchor) : position,
					head: position,
				}),
			),
		);
		editor.presentationEditor?.scrollToPosition(position);
	}
	return async (input: EditorInput) => {
		const editor = getEditor();
		const view = editor?.view;
		if (!editor || !view || !canEdit() || view.composing) return;
		if (input.type === "command") {
			preferredX = undefined;
			if (!runParagraphCommand(editor, input.command)) return;
		} else if (input.type === "text") {
			preferredX = undefined;
			if (!input.text) return;
			if (/[\r\n]/.test(input.text)) {
				const clipboardData = new DataTransfer();
				clipboardData.setData("text/plain", input.text);
				view.pasteText(
					input.text,
					new ClipboardEvent("paste", { clipboardData }),
				);
			} else
				view.dispatch(view.state.tr.insertText(input.text).scrollIntoView());
		} else {
			const { key } = input;
			if (key === "Escape") {
				(view.dom as HTMLElement).blur();
				return;
			}
			if ((input.ctrlKey || input.metaKey) && key.toLowerCase() === "a")
				editor.commands.selectAll();
			else if (
				/^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(key)
			)
				navigate(editor, input);
			else {
				preferredX = undefined;
				const event = new KeyboardEvent("keydown", {
					...input,
					bubbles: true,
					cancelable: true,
				});
				const handled = view.someProp("handleKeyDown", (handler) =>
					handler(view, event),
				);
				if (!handled) {
					if (key === "Tab") {
						if (!input.shiftKey) editor.commands.insertTabChar();
					} else if (key === "Backspace" || key === "Delete") {
						const { from, to, head, empty } = view.state.selection;
						const next = empty
							? adjacent(
									editor,
									head,
									key === "Backspace" ? -1 : 1,
									!!(input.ctrlKey || input.altKey),
								)
							: to;
						view.dispatch(
							view.state.tr
								.delete(Math.min(from, next), Math.max(to, next))
								.scrollIntoView(),
						);
					} else if (
						Array.from(key).length === 1 &&
						!input.ctrlKey &&
						!input.metaKey &&
						!input.altKey
					) {
						view.dispatch(
							view.state.tr
								.insertText(input.shiftKey ? key.toUpperCase() : key)
								.scrollIntoView(),
						);
					}
				}
			}
		}
		editor.focus();
	};
}
