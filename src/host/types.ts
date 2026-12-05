export interface DocumentInput {
	name: string;
	uri?: string;
	file?: File;
	/** Input file access; the plugin can still edit a copy when this is true. */
	readOnly?: boolean;
	signal?: AbortSignal;
}
export interface FileStat {
	name?: string;
	size?: number;
	length?: number;
	lastModified?: number;
	mtime?: number;
	canWrite?: boolean;
}
export interface FileSystem {
	readFile(): Promise<ArrayBuffer>;
	writeFile(data: ArrayBuffer): Promise<unknown>;
	createFile(name: string, data?: ArrayBuffer): Promise<string>;
	stat(): Promise<FileStat>;
	exists(): Promise<boolean>;
}
export interface EditorTab {
	id: string;
	uri?: string;
	filename: string;
	type: string;
	isUnsaved: boolean;
	readonly canSave?: boolean;
	pinned?: boolean;
	content?: HTMLElement;
	makeActive(): void;
	save(): Promise<unknown>;
	saveAs(): Promise<unknown>;
	remove(
		force?: boolean,
		options?: { ignorePinned?: boolean },
	): Promise<boolean>;
	hasUnsavedChanges(): boolean;
	writeCanRun?(callback: () => boolean | Promise<boolean>): Promise<void>;
	on(name: "save", fn: (event: DocumentSaveEvent) => void): void;
	off(name: "save", fn: (event: DocumentSaveEvent) => void): void;
	on(name: string, fn: (event: Event) => void): void;
	off(name: string, fn: (event: Event) => void): void;
}
export interface DocumentSaveEvent {
	target: EditorTab;
	saveAs: boolean;
	respondWith(result: Promise<boolean>): void;
}
export interface EditorManager {
	emit?(name: string, tab: EditorTab): void;
	activeFile?: EditorTab;
	files: EditorTab[];
	getFile(value: string, key: string): EditorTab | undefined;
	on(name: string, fn: (tab: EditorTab) => void): void;
	off(name: string, fn: (tab: EditorTab) => void): void;
}
/** The page supplied by Acode's plugin initializer owns show/hide and native Back. */
export interface PluginPage extends HTMLElement {
	body: HTMLElement;
	show(): void;
	hide(): void;
	settitle(title: string): void;
	onhide?: () => void;
}
export interface Acode {
	require(name: "keyboard"): {
		on(
			event: "keyboardShowStart" | "keyboardShow" | "keyboardHide",
			listener: () => void,
		): void;
		off(
			event: "keyboardShowStart" | "keyboardShow" | "keyboardHide",
			listener: () => void,
		): void;
	};
	require(
		name: "page",
	): (
		title: string,
	) => HTMLElement & { body: HTMLElement; hide(): void; onhide?: () => void };
	require(
		name: "contextMenu",
	): (options: {
		items: [string, string][];
		left: string;
		top: string;
		onselect(value: string): void;
		onhide(): void;
	}) => HTMLElement & { show(): void; hide(): void };
	require(name: "helpers"): { toInternalUri(url: string): Promise<string> };
	require(name: "Url"): { join: (base: string, name: string) => string };
	require(
		name: "EditorFile",
	): new (name: string, options: Record<string, unknown>) => EditorTab;
	require(name: "fsOperation"): (uri: string) => FileSystem;
	require(
		name: "fileBrowser",
	): (
		mode: string,
		title: string,
	) => Promise<{ url: string; name?: string } | undefined>;
	require(
		name: "prompt",
	): (
		title: string,
		value?: string,
		type?: string,
		options?: Record<string, unknown>,
	) => Promise<string | number | null>;
	require(
		name: "confirm",
	): (title: string, message: string) => Promise<boolean>;
	require(name: "alert"): (title: string, message: string) => Promise<unknown>;
	require(
		name: "select",
	): (
		title: string,
		items: DialogItem[],
		options?: Record<string, unknown>,
	) => Promise<string>;
	require(
		name: "multiPrompt",
	): (
		title: string,
		inputs: (NativeDialogField | (string | NativeDialogField)[])[],
	) => Promise<Record<string, string | boolean>>;
	require(name: "colorPicker"): (color: string) => Promise<string>;
	require(
		name: "dialogBox",
	): (title: string, html: string, ok?: string, cancel?: string) => NativeBox;
	setPluginInit(
		id: string,
		init: (baseUrl: string, page?: PluginPage) => Promise<void>,
	): void;
	setPluginUnmount(id: string, destroy: () => Promise<void>): void;
	registerFileHandler(
		id: string,
		options: {
			extensions: string[];
			handleFile: (file: {
				name: string;
				uri: string;
				readOnly: boolean;
				options: { signal?: AbortSignal };
			}) => Promise<void>;
		},
	): void;
	unregisterFileHandler(id: string): void;
	addCommand?(command: {
		name: string;
		description: string;
		requiresView?: boolean;
		readOnly?: boolean;
		exec: () => void;
	}): void;
	removeCommand?(name: string): void;
	registerQuickToolsAdapter?(
		tab: EditorTab,
		adapter: import("../engines/types").QuickToolsAdapter,
	): () => void;
}
export interface DialogItem {
	value: string;
	text: string;
	subText?: string;
	disabled?: boolean;
}
export interface DialogField {
	id: string;
	name: string;
	type?: string;
	value?: string | number | boolean;
	required?: boolean;
	match?: RegExp;
}
interface NativeDialogField extends DialogField {
	placeholder?: string;
	onchange?: () => void;
}
export interface NativeBox {
	hide(): void;
	then(callback: (children: HTMLCollection) => void): NativeBox;
	onhide(callback: () => void): NativeBox;
	ok(callback: () => void): NativeBox;
	cancel(callback: () => void): NativeBox;
}
export interface ColorResetOptions {
	label: string;
	clearLabel: string;
	cleared: boolean;
}
export interface DocumentDialogs {
	readonly busy: boolean;
	subscribe?(listener: () => void): () => void;
	menu(items: DialogItem[], x: number, y: number): Promise<string | null>;
	prompt(
		title: string,
		value?: string,
		type?: string,
		options?: Record<string, unknown>,
	): Promise<string | null>;
	select(
		title: string,
		items: DialogItem[],
		selected?: string,
	): Promise<string | null>;
	fields(
		title: string,
		fields: DialogField[],
		options?: { changedOnly?: boolean },
	): Promise<Record<string, string | boolean> | null>;
	color(value: string): Promise<`#${string}` | null>;
	/** Resolves `null` when cancelled and `undefined` when the reset choice is picked. */
	colorWithReset?(
		value: string,
		options?: ColorResetOptions,
	): Promise<`#${string}` | null | undefined>;
	error(error: unknown): Promise<void>;
	folder(title: string): Promise<string | null>;
	pickFile(title: string): Promise<DocumentInput | null>;
	box(
		title: string,
		mount: (root: ShadowRoot) => void,
		close: () => void,
		submit?: () => boolean | void,
	): () => void;
}
export interface SaveResult {
	uri: string;
	name: string;
}
export type DocumentAction = () => void | Promise<unknown>;
export type DocumentActions = Partial<
	Record<import("./actions").ActionId, DocumentAction>
>;
export interface ToolbarItem {
	label: string;
	icon: import("../components/Icon").IconName;
	value?: string;
	order: number;
	group?: "format" | "insert" | "document";
	expanded?: boolean;
	disabled?: boolean;
	pressed?: boolean | "mixed";
	tone?: "default" | "accent" | "danger";
	placement?: "trailing";
}
export type ToolbarActions = Partial<
	Record<import("./actions").ActionId, ToolbarItem>
>;
export type ToolbarEntry = ToolbarItem & { id: import("./actions").ActionId };
export interface ActionRegistration {
	updateToolbar(toolbar: ToolbarActions): void;
	dispose(): void;
}
export interface WorkspaceHost {
	recovery?: import("../recovery/store").RecoveryPayload;
	registerRecovery?(
		capture: () => Promise<import("../recovery/store").RecoveryPayload>,
	): () => void;
	recoveryChanged?(): void;
	subscribeKeyboard?(listener: (visible: boolean) => void): () => void;
	registerRun?(run: () => void | Promise<void>): () => void;
	haptic?(): void;
	openPage?(
		title: string,
		mount: (root: ShadowRoot, close: () => void) => () => void,
		options?: { fullBleed?: boolean },
	): () => void;
	clipboard?: {
		readText(): Promise<string>;
		writeText(text: string): Promise<void>;
	};
	registerQuickTools?(
		adapter: import("../engines/types").QuickToolsAdapter,
	): () => void;
	input: DocumentInput;
	root: ShadowRoot;
	baseUrl: string;
	assetUrl(path: string): Promise<string>;
	dialogs: DocumentDialogs;
	isActive(): boolean;
	handleShortcut(event: KeyboardEvent): void;
	read(): Promise<File>;
	readFile(input: DocumentInput): Promise<File>;
	save(
		serialize: (name: string) => Promise<ArrayBuffer>,
		saveAs?: boolean,
		/** A different name (such as .csv → .xlsx) asks for a new destination with that extension. */
		suggestedName?: string,
	): Promise<SaveResult | undefined>;
	setDirty(dirty: boolean): void;
	registerActions(
		actions: DocumentActions,
		toolbar?: ToolbarActions,
	): ActionRegistration;
	getToolbar(): readonly ToolbarEntry[];
	subscribeActions(listener: () => void): () => void;
	executeAction(id: import("./actions").ActionId): Promise<void>;
	registerSave(save: (saveAs: boolean) => Promise<boolean>): () => void;
	open(input: DocumentInput): void;
}
