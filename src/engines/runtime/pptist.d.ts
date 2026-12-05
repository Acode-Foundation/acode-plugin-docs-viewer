declare module "pptist/utils/prosemirror" {
	import type { DirectEditorProps, EditorView } from "prosemirror-view";
	import type { Node } from "prosemirror-model";
	export function initProsemirrorEditor(
		dom: Element,
		content: string,
		props: Omit<DirectEditorProps, "state">,
	): EditorView;
	export function createDocument(content: string): Node;
}
declare module "*.vue" {
	const component: import("vue").Component;
	export default component;
}

declare module "prosemirror-commands" {
	export function toggleMark(
		type: import("prosemirror-model").MarkType,
	): import("prosemirror-state").Command;
}
