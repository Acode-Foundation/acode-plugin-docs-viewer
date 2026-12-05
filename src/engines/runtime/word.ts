import "../../polyfill/crypto";
import installObjectInteractions from "../../lib/objectInteractions";
import {
	extraFormattingTools,
	extraFormattingCapabilities,
} from "../../office/formatting/formattingTools";
import {
	wordExtraStyle,
	executeWordFormatting,
} from "../../office/formatting/wordFormatting";
import installObjectHold from "../../lib/objectInteractions";
import { recoveryValue } from "../../recovery/controller";
import {
	wordCheckpoint,
	restoreWordCheckpoint,
	type WordRecovery,
} from "./wordRecovery";
import { contentState } from "../contentState";
import { wordContent, sameWordContent } from "./wordContent";
import type { SuperDoc as SuperDocInstance, Config } from "superdoc";
import { closeHistory } from "prosemirror-history";
import { serve } from "./bridge";
import { installAndroidEnter } from "./androidEnter";
import { createWordInput } from "./wordInput";
import { wordSelectionClass, replaceWordSelection } from "./wordSelection";
import { wordSurface, paintedWordElement, wordGeometry } from "./wordSurface";
import { installWordZoom } from "./wordZoom";
import { installWordCaret } from "./wordCaret";
import { wordFormatState } from "./wordFormat";
import {
	selectedWordObject,
	selectedWordImage,
	imagePlacement,
	setImagePlacement,
} from "./wordObjects";
import { installWordObjects } from "./wordObjectControls";
import { installWordTouchSelection } from "./wordTouchSelection";
import { canRunParagraphCommand, paragraphCommands } from "./wordParagraphs";
import type {
	EditorSession,
	EditorState,
	EditorSelection,
	SelectionMenuRequest,
} from "../types";

installObjectInteractions(document);

declare global {
	interface Window {
		SuperDoc: new (config: Config) => SuperDocInstance;
	}
}

export async function openWord(
	input: {
		bytes: ArrayBuffer;
		recovery?: import("../../recovery/store").RecoveryPayload;
		name: string;
		readOnly: boolean;
	},
	reportError: (error: unknown) => void = console.error,
): Promise<EditorSession> {
	const recovered = recoveryValue<WordRecovery>(input.recovery, "word");
	const checkpoint = wordCheckpoint();
	let lastView = recovered?.view || { zoom: 100, left: 0, top: 0 };
	const rememberView = () => {
		const viewport = document.querySelector<HTMLElement>(
			".super-editor-container.contained",
		);
		if (viewport?.clientWidth && viewport.clientHeight)
			lastView = {
				zoom: editor.getZoomState().value,
				left: viewport.scrollLeft,
				top: viewport.scrollTop,
			};
		return lastView;
	};
	const scrolled = () => {
		rememberView();
		publish();
	};
	let restoredBody = false;
	let revision = 0,
		loaded = false,
		closed = false,
		saving = false;
	let surface: ReturnType<typeof wordSurface> | undefined;
	let content:
		| ReturnType<typeof contentState<ReturnType<typeof wordContent>>>
		| undefined;
	let snapshot: ReturnType<typeof wordContent> | undefined;
	let snapshotRevision = -1;
	const readContent = () => {
		if (snapshotRevision !== revision) {
			snapshot = wordContent(
				surface?.presentation?.editor || editor.activeEditor!,
			);
			snapshotRevision = revision;
		}
		return snapshot!;
	};
	const activeEditor = () => surface?.getEditor() || editor.activeEditor;
	const selectionFormat = () =>
		wordFormatState(activeEditor()!, true, (pos) =>
			paintedWordElement(activeEditor()!, pos, surface?.presentation),
		);
	const listeners = new Set<() => void>();
	const publish = () => {
		objects?.refresh();
		touchSelection?.refresh();
		if (!closed) for (const fn of listeners) fn();
	};
	let resolveReady!: () => void, rejectReady!: (error: unknown) => void;
	let removePinch = () => {};
	let removeCaret = () => {};
	let removeObjectHold = () => {};
	let objects: ReturnType<typeof installWordObjects> | undefined;
	let touchSelection: ReturnType<typeof installWordTouchSelection> | undefined;
	let formatFrame = 0;
	const refreshFormat = () => {
		if (closed || formatFrame) return;
		formatFrame = requestAnimationFrame(() => {
			formatFrame = 0;
			formatState = undefined;
			publish();
		});
	};
	const menuListeners = new Set<(request: SelectionMenuRequest) => void>();
	const ready = new Promise<void>((resolve, reject) => {
		resolveReady = resolve;
		rejectReady = reject;
	});
	const editor = new window.SuperDoc({
		selector: "#editor",
		document: new File([input.bytes], input.name, {
			type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		}),
		documentMode: input.readOnly ? "viewing" : "editing",
		contained: true,
		uiDisplayFallbackFont: '"Noto Sans", system-ui, sans-serif',
		disablePiniaDevtools: true,
		allowSelectionInViewMode: true,
		modules: { comments: false },
		disableContextMenu: true,
		telemetry: { enabled: false },
		proofing: { enabled: false },
		onEditorCreate: ({ editor: body }) => {
			if (recovered && !restoredBody && !body.options.isHeaderOrFooter) {
				restoredBody = true;
				try {
					restoreWordCheckpoint(body, recovered);
				} catch (error) {
					rejectReady(error);
				}
			}
		},
		onReady: () => {
			loaded = true;
			if (editor.activeEditor)
				surface = wordSurface(editor.activeEditor, publish);
			content = contentState(readContent(), sameWordContent);
			if (recovered) content.restore(recovered.saved);
			surface?.presentation?.on("historyStateChange", publish);
			surface?.presentation?.on("layoutUpdated", refreshFormat);
			editor.setZoomMode("fit-width");
			const viewport = document.querySelector<HTMLElement>(
				".super-editor-container.contained",
			);
			if (viewport) {
				removeObjectHold = installObjectHold(viewport, (target) => {
					if (!loaded || closed || saving || input.readOnly) return;
					const image = target.closest<HTMLElement>("[data-image-metadata]");
					const active = activeEditor();
					const pos = Number(image?.dataset.pmStart);
					if (
						!image ||
						!active ||
						!Number.isInteger(pos) ||
						active.state.doc.nodeAt(pos)?.type.name !== "image"
					)
						return;
					const Selection = wordSelectionClass(active.state.selection);
					replaceWordSelection(
						active,
						Selection.fromJSON(active.state.doc, { type: "node", anchor: pos }),
					);
					publish();
				});
				removePinch = installWordZoom(editor, viewport, () => revision);
				removeCaret = installWordCaret(editor, viewport);
				objects = installWordObjects(
					viewport,
					activeEditor,
					() => loaded && !closed && !saving && !input.readOnly,
					() => revision,
					reportError,
					surface?.presentation,
				);
			}
			// iOS also needs it: SuperDoc otherwise focuses and drag-selects on every scroll.
			if (viewport && navigator.maxTouchPoints > 0) {
				touchSelection = installWordTouchSelection(
					viewport,
					activeEditor,
					(point) => {
						if (closed || saving) return;
						const request = { ...point, selection: captureSelection() };
						for (const listener of menuListeners) listener(request);
					},
					(event, activateBody) =>
						surface?.ownsPoint(event, activateBody) ?? true,
					surface?.presentation,
					() => loaded && !closed && !saving && !input.readOnly,
				);
			}
			if (recovered && viewport) {
				editor.setZoom(recovered.view.zoom);
				requestAnimationFrame(() =>
					requestAnimationFrame(() => {
						if (!closed)
							viewport.scrollTo(recovered.view.left, recovered.view.top);
					}),
				);
			}
			viewport?.addEventListener("scroll", scrolled, { passive: true });
			resolveReady();
			publish();
		},
		onEditorUpdate: () => {
			if (loaded) {
				revision++;
				publish();
			}
		},

		onContentError: ({ error }) => rejectReady(error),
		onException: (event) => {
			if (!loaded) rejectReady(Error(JSON.stringify(event)));
		},
	});
	const commands = () => activeEditor()?.commands;
	const directInput = createWordInput(
		activeEditor,
		() => loaded && !closed && !saving && !input.readOnly,
		() => {
			const active = activeEditor();
			return active && wordGeometry(active, surface?.presentation);
		},
	);
	function captureSelection(): EditorSelection {
		const active = activeEditor(),
			selection = active?.state.selection;
		return {
			revision,
			value: selection
				? {
						from: selection.from,
						to: selection.to,
						selection: selection.toJSON(),
						surface: surface?.version ?? 0,
						...selectionFormat(),
						...wordExtraStyle(activeEditor()),
						placement: imagePlacement(selectedWordImage(active)?.node.attrs),
					}
				: null,
		};
	}
	function validateSelection(selection: EditorSelection) {
		const value = selection?.value as
			| { selection?: unknown; surface?: number }
			| undefined;
		const active = activeEditor();
		if (
			closed ||
			saving ||
			selection?.revision !== revision ||
			value?.surface !== (surface?.version ?? 0) ||
			!active ||
			JSON.stringify(value?.selection) !==
				JSON.stringify(active.state.selection.toJSON())
		)
			throw Error("The document selection changed. Select the content again.");
		return active;
	}
	const removeAndroidEnter = /Android/i.test(navigator.userAgent)
		? installAndroidEnter(
				document,
				() => activeEditor()?.view,
				() => loaded && !closed && !saving && !input.readOnly,
			)
		: () => {};
	let formatState:
		| NonNullable<SuperDocInstance["activeEditor"]>["state"]
		| undefined;
	let format: ReturnType<typeof wordFormatState> = {};
	const state = (): EditorState => {
		const history = surface?.presentation?.getHistoryState();
		const rendering = activeEditor()?.getAttributes("paragraph")
			.listRendering as { numberingType?: string } | undefined;
		const numbering = rendering?.numberingType;
		if (loaded && activeEditor() && formatState !== activeEditor()!.state) {
			formatState = activeEditor()!.state;
			format = selectionFormat();
		}
		const image = selectedWordImage(activeEditor());
		return {
			revision,
			dirty: loaded && !!content?.isDirty(readContent()),
			readOnly: input.readOnly,
			busy: !loaded || saving,
			fontSize: format.size,
			inputCommands: Object.fromEntries(
				paragraphCommands.map((command) => [
					command,
					loaded &&
						!saving &&
						!input.readOnly &&
						canRunParagraphCommand(activeEditor(), command),
				]),
			),
			capabilities: {
				...extraFormattingCapabilities(
					loaded && !input.readOnly && !image,
					wordExtraStyle(activeEditor()),
				),
				...(image && !input.readOnly
					? { "object-layout": { enabled: !saving } }
					: {}),
				...(loaded && !input.readOnly && selectedWordObject(activeEditor())
					? { "delete-object": { enabled: !saving } }
					: {}),
				find: { enabled: loaded },
				previous: { enabled: loaded },
				next: { enabled: loaded },
				format: { enabled: loaded && !input.readOnly && !image },
				bold: {
					enabled: loaded && !input.readOnly && !image,
					selected: image
						? false
						: format.bold === null
							? "mixed"
							: !!format.bold,
				},
				italic: {
					enabled: loaded && !input.readOnly && !image,
					selected: image
						? false
						: format.italic === null
							? "mixed"
							: !!format.italic,
				},
				"text-color": { enabled: loaded && !input.readOnly && !image },
				undo: { enabled: loaded && !input.readOnly && !!history?.canUndo },
				redo: { enabled: loaded && !input.readOnly && !!history?.canRedo },
				"zoom-in": { enabled: loaded },
				"zoom-out": { enabled: loaded },
				"fit-width": { enabled: loaded },
				image: { enabled: loaded && !input.readOnly },
				"insert-table": { enabled: loaded && !input.readOnly },
				"page-break": {
					enabled:
						loaded && !input.readOnly && !activeEditor()?.isActive("table"),
				},
				"bullet-list": {
					enabled: loaded && !input.readOnly,
					selected: numbering === "bullet",
				},
				"numbered-list": {
					enabled: loaded && !input.readOnly,
					selected: !!numbering && numbering !== "bullet",
				},
			},
		};
	};
	return {
		ready,
		input: directInput,
		subscribeSelectionMenu(listener) {
			menuListeners.add(listener);
			return () => {
				menuListeners.delete(listener);
			};
		},
		async clipboard(action, selection, text) {
			const active = validateSelection(selection);
			if (action === "copy") {
				const range = active.state.selection;
				return active.state.doc.textBetween(
					range.from,
					range.to,
					"\n",
					"\ufffc",
				);
			}
			if (action === "selectall") {
				active.commands.selectAll();
				touchSelection?.showMenu();
				return;
			}
			if (input.readOnly) return;
			if (action === "cut") {
				active.commands.deleteSelection();
				active.focus();
			}
			if (action === "paste")
				await directInput({ type: "text", text: text || "" });
		},
		async focus() {
			if (loaded && !closed && !input.readOnly) activeEditor()?.focus();
		},
		getState: state,
		subscribe(fn) {
			listeners.add(fn);
			return () => listeners.delete(fn);
		},
		async captureSelection() {
			return captureSelection();
		},
		async restoreSelection(selection) {
			if (
				selection.revision !== revision ||
				(selection.value as { surface?: number })?.surface !==
					(surface?.version ?? 0)
			)
				throw Error("The document selection has changed.");
			const active = activeEditor();
			const value = selection.value as {
				selection?: unknown;
				surface?: number;
			} | null;
			if (active?.view && value?.selection) {
				const current = active.state.selection;
				if (
					JSON.stringify(current.toJSON()) === JSON.stringify(value.selection)
				)
					return;
				const Selection = wordSelectionClass(current);
				active.view.dispatch(
					active.state.tr.setSelection(
						Selection.fromJSON(active.state.doc, value.selection),
					),
				);
			}
		},
		async execute(action, value) {
			await ready;
			if (closed || saving || !state().capabilities[action]?.enabled) return;
			if (action in extraFormattingTools) {
				const active = activeEditor();
				if (!active) return;
				active.dispatch(closeHistory(active.state.tr));
				executeWordFormatting(active, action, value);
				active.dispatch(closeHistory(active.state.tr));
				publish();
				return;
			}
			if (action === "delete-object") {
				const selection = value as EditorSelection | undefined;
				const selected = selection?.value as
					| { selection?: unknown; surface?: number }
					| undefined;
				const active = activeEditor();
				if (
					!active ||
					selection?.revision !== revision ||
					selected?.surface !== (surface?.version ?? 0) ||
					JSON.stringify(selected?.selection) !==
						JSON.stringify(active.state.selection.toJSON())
				)
					throw Error(
						"The selected object changed. Select it again before deleting.",
					);
				const object = selectedWordObject(active);
				if (object === "table") return active.commands.deleteTable();
				if (object === "node") return active.commands.deleteSelection();
				return;
			}
			if (action === "object-layout")
				return setImagePlacement(activeEditor()!, String(value));
			if (action === "bold" || action === "italic") {
				const active = activeEditor()!;
				const enabled = wordFormatState(active, false)[action] !== true;
				active.dispatch(closeHistory(active.state.tr));
				active.commands[
					action === "bold"
						? enabled
							? "setBold"
							: "unsetBold"
						: enabled
							? "setItalic"
							: "unsetItalic"
				]();
				active.dispatch(closeHistory(active.state.tr));
				return;
			}
			if (action === "undo") return surface?.presentation?.undo();
			if (action === "redo") return surface?.presentation?.redo();
			if (action === "bullet-list") return commands()?.toggleBulletList();
			if (action === "numbered-list") return commands()?.toggleOrderedList();
			if (action === "page-break") return commands()?.insertPageBreak();
			if (action === "find") {
				const matches = commands()?.search(String(value), {
					highlight: true,
					maxMatches: 1000,
				});
				if (!matches?.length) throw Error("No matches found.");
				return editor.goToSearchResult(matches[0]);
			}
			if (action === "previous" || action === "next")
				document
					.querySelector(".super-editor-container.contained")
					?.scrollBy({ top: (action === "next" ? 1 : -1) * innerHeight * 0.8 });
			if (action === "insert-table")
				return commands()?.insertTable(value as { rows: number; cols: number });
			if (action === "image")
				return commands()?.setImage(
					value as { src: string; size: { width: number; height: number } },
				);
			if (action === "fit-width") return editor.setZoomMode("fit-width");
			if (action === "zoom-in" || action === "zoom-out")
				return editor.setZoom(
					Math.max(
						25,
						Math.min(
							300,
							editor.getZoomState().value + (action === "zoom-in" ? 10 : -10),
						),
					),
				);
			if (action === "text-color") return commands()?.setColor(String(value));
			if (action === "format") {
				const format = value as {
					bold?: boolean;
					italic?: boolean;
					size?: number;
				};
				if (
					format.bold === undefined &&
					format.italic === undefined &&
					!format.size
				)
					return;
				if (format.size !== undefined) {
					if (
						!Number.isFinite(format.size) ||
						format.size < 1 ||
						format.size > 200
					)
						throw Error("Enter a font size between 1 and 200 pt.");
					if (
						format.bold === undefined &&
						format.italic === undefined &&
						selectionFormat().size === format.size
					)
						return;
				}
				const chain = activeEditor()?.chain();
				if (!chain) return;
				if (format.bold !== undefined)
					chain[format.bold ? "setBold" : "unsetBold"]();
				if (format.italic !== undefined)
					chain[format.italic ? "setItalic" : "unsetItalic"]();
				if (format.size) chain.setFontSize(`${format.size}pt`);
				const view = activeEditor()?.view;
				if (view) view.dispatch(closeHistory(view.state.tr));
				chain.run();
				if (view) view.dispatch(closeHistory(view.state.tr));
			}
		},
		async captureRecovery() {
			await ready;
			const body = surface?.presentation?.editor || editor.activeEditor!;
			return {
				version: 1,
				kind: "word",
				dirty: content!.isDirty(readContent()),
				value: await checkpoint(body, content!.saved, rememberView(), revision),
			};
		},
		async serialize(name, expectedRevision) {
			await ready;
			if (closed || input.readOnly || revision !== expectedRevision)
				throw Error("This document cannot be saved in its current state.");
			if (!/\.docx$/i.test(name))
				throw Error("The direct Word editor writes DOCX files only.");
			if (saving) throw Error("A save is already being prepared.");
			const prepared = readContent();
			saving = true;
			publish();
			try {
				await new Promise<void>((resolve) =>
					requestAnimationFrame(() => setTimeout(resolve, 0)),
				);
				const blob = await editor.export({
					exportType: ["docx"],
					triggerDownload: false,
				});
				const bytes = await blob.arrayBuffer();
				if (closed || revision !== expectedRevision)
					throw Error("The document changed during saving.");
				content?.prepare(expectedRevision, prepared);
				return { revision: expectedRevision, bytes };
			} finally {
				saving = false;
				publish();
			}
		},
		async acknowledgeSave(savedRevision) {
			content?.acknowledge(savedRevision);
			publish();
		},
		dispose() {
			closed = true;
			document
				.querySelector(".super-editor-container.contained")
				?.removeEventListener("scroll", scrolled);
			cancelAnimationFrame(formatFrame);
			surface?.presentation?.off("layoutUpdated", refreshFormat);
			removeAndroidEnter();
			removePinch();
			removeCaret();
			removeObjectHold();
			objects?.dispose();
			touchSelection?.dispose();
			menuListeners.clear();
			listeners.clear();
			surface?.dispose();
			surface?.presentation?.off("historyStateChange", publish);
			editor.destroy();
		},
	};
}
serve(openWord);
