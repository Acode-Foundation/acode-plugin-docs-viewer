import type { ActionId } from "host/actions";

export interface EditorState {
	revision: number;
	dirty?: boolean;
	readOnly: boolean;
	busy: boolean;
	pendingInput?: boolean;
	selection?: {
		kind:
			| "text"
			| "object"
			| "slide"
			| "cells"
			| "rows"
			| "columns"
			| "sheet"
			| "notes";
		id?: string;
	};
	page?: { index: number; count: number; names?: string[]; ids?: string[] };
	inputCapabilities?: { text: boolean; keys: string[]; clipboard: boolean };
	fontSize?: number | null;
	inputCommands?: Partial<Record<ParagraphCommand, boolean>>;
	capabilities: Partial<
		Record<ActionId, { enabled: boolean; selected?: boolean | "mixed" }>
	>;
}

/** Engine-owned selection handles must never be reused after another revision. */
export interface EditorSelection {
	revision: number;
	value: unknown;
}
export interface SelectionMenuRequest {
	selection: EditorSelection;
	x: number;
	y: number;
}
export type ClipboardAction = "copy" | "cut" | "paste" | "selectall";

export interface SerializedDocument {
	revision: number;
	bytes: ArrayBuffer;
}

export interface EditorKey {
	key: string;
	shiftKey?: boolean;
	ctrlKey?: boolean;
	altKey?: boolean;
	metaKey?: boolean;
}
export type ParagraphCommand =
	| "copylinesup"
	| "copylinesdown"
	| "movelinesup"
	| "movelinesdown";
export type EditorInput =
	| { type: "text"; text: string }
	| { type: "command"; command: ParagraphCommand }
	| ({ type: "key" } & EditorKey);
export type QuickToolsAction =
	| EditorInput
	| { type: "command"; command: string }
	| { type: "modifier"; key: string };
export interface QuickToolsAdapter {
	getState(): { enabled: boolean; busy: boolean };
	canHandle(action: QuickToolsAction): boolean;
	subscribe(listener: () => void): () => void;
	captureSelection(): Promise<EditorSelection>;
	restoreSelection(selection: EditorSelection): Promise<void>;
	execute(
		action: QuickToolsAction,
		context: { signal: AbortSignal },
	): Promise<void>;
	focus(): void | Promise<void>;
	onError(error: unknown): void;
}

export interface EditorSession {
	readonly ready: Promise<void>;
	captureRecovery?(): Promise<import("../recovery/store").RecoveryPayload>;
	getState(): EditorState;
	subscribe(listener: () => void): () => void;
	captureSelection(): Promise<EditorSelection>;
	restoreSelection(selection: EditorSelection): Promise<void>;
	execute(action: ActionId, value?: unknown): Promise<unknown>;
	input?(input: EditorInput): Promise<void>;
	focus?(): Promise<void>;
	subscribeSelectionMenu?(
		listener: (request: SelectionMenuRequest) => void,
	): () => void;
	clipboard?(
		action: ClipboardAction,
		selection: EditorSelection,
		text?: string,
	): Promise<string | void>;
	serialize(name: string, revision: number): Promise<SerializedDocument>;
	commit?(): Promise<void>;
	acknowledgeSave?(revision: number): Promise<void>;
	setKeyboardVisible?(visible: boolean): Promise<void>;
	dispose(): void;
}
