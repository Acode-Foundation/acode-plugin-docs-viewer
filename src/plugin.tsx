import "core-js/stable";
import {
	recoveryId,
	openRecoveryStore,
	checkpointQueue,
	type RecoveryRecord,
	type RecoveryPayload,
} from "./recovery/store";
import { createDocumentFile } from "./lib/documentFile";
import ResizeObserver from "resize-observer-polyfill";
import { createRoot } from "react-dom/client";
import installObjectInteractions from "./lib/objectInteractions";
import { usePreferences } from "./preferences/PreferencesContext";
import manifest from "../plugin.json";
import App from "./App";
import { WorkspaceContext } from "./host/WorkspaceContext";
import { compatibilityMessage, extensions } from "./host/compatibility";
import {
	readDocument,
	chooseSaveDestination,
	copyName,
	isFileAccessError,
} from "./host/io";
import { createDialogs } from "./host/dialogs";
import { clipboard } from "./host/clipboard";
import { documentIcon, installDocumentIcons } from "./host/fileIcons";
import { shortcutAction, type ActionId } from "./host/actions";
import { createActionRegistry } from "./host/actionRegistry";
import { registerCommandCatalog } from "./host/commandCatalog";
import { createDocumentPage, registerPresentation } from "./host/presentation";
import type {
	Acode,
	DocumentInput,
	EditorTab,
	WorkspaceHost,
	DocumentActions,
	PluginPage,
} from "./host/types";

export async function initialize(
	acode: Acode,
	baseUrl: string,
	page?: PluginPage,
) {
	if (!window.ResizeObserver) window.ResizeObserver = ResizeObserver;
	const problem = compatibilityMessage();
	if (problem || !acode.registerFileHandler) {
		await acode.require("alert")(
			"Docs unavailable",
			problem ||
				"Update Acode to a version with custom document file handlers.",
		);
		return { ready: Promise.resolve(), destroy: async () => {} };
	}
	const manager = window.editorManager;
	const tabs = new Map<
		EditorTab,
		{
			dispose(): void;
			flush(): Promise<void>;
			dirty(): boolean;
			actions: DocumentActions;
			host: WorkspaceHost;
		}
	>();
	let disposed = false;
	const assetBase = baseUrl.replace(/\/?$/, "/") + "dist/";
	const removeIcons = installDocumentIcons();
	const globalDialogs = createDialogs(acode, assetBase, () => !disposed);
	let recoveryFailed = false;
	const recoveryError = (error: unknown) => {
		if (disposed || recoveryFailed || (error as Error)?.name === "AbortError")
			return;
		recoveryFailed = true;
		void globalDialogs.dialogs.error(
			`Document recovery could not be updated. Save your edits before restarting. ${String((error as Error)?.message || error)}`,
		);
	};
	const recovery = await openRecoveryStore().catch((error) => {
		recoveryError(error);
		return undefined;
	});
	const rememberFiles = () => {
		try {
			return (
				(acode.require as (name: string) => any)("settings").value
					.rememberFiles !== false
			);
		} catch {
			return true;
		}
	};
	let restoring = true,
		interacted = false;
	const interaction = () => {
		interacted = true;
	};
	document.addEventListener("pointerdown", interaction, true);
	document.addEventListener("keydown", interaction, true);
	const flushRecovery = () =>
		Promise.all([...tabs.values()].map((entry) => entry.flush()));
	const background = () => {
		void flushRecovery();
	};
	document.addEventListener("pause", background);
	document.addEventListener("visibilitychange", background);
	const activeChanged = () => {
		if (!restoring && recovery)
			void recovery
				.setActive(manager.activeFile?.id || "")
				.catch(recoveryError);
	};
	manager.on("switch-file", activeChanged);
	const globalActions: DocumentActions = {
		open: async () => {
			const input = await globalDialogs.dialogs.pickFile("Open document");
			if (input) open(input);
		},
		"new-pdf": async () => {
			const problem = compatibilityMessage("pdf");
			if (problem) throw Error(problem);
			const format = await globalDialogs.dialogs.select("New PDF", [
				{ value: "a4-portrait", text: "A4 · Portrait" },
				{ value: "a4-landscape", text: "A4 · Landscape" },
				{ value: "letter-portrait", text: "US Letter · Portrait" },
				{ value: "letter-landscape", text: "US Letter · Landscape" },
			]);
			if (!format || disposed) return;
			const { default: create, getNewPdfPageSize } =
				await import("./tools/pdf-editor/lib/pdfBlankPage");
			const size = getNewPdfPageSize(
				format.startsWith("letter") ? "letter" : "a4",
				format.endsWith("landscape") ? "landscape" : "portrait",
			);
			const file = await create(size, "Untitled.pdf");
			open({ name: file.name, file });
		},
	};
	async function execute(id: ActionId) {
		if (id === "haptic") {
			usePreferences().haptic();
			return;
		}
		if (disposed || globalDialogs.dialogs.busy) return;
		const active = manager.activeFile && tabs.get(manager.activeFile);
		if (active?.host.dialogs.busy) return;
		try {
			await (globalActions[id] || active?.actions[id])?.();
		} catch (error) {
			await (active?.host.dialogs || globalDialogs.dialogs).error(error);
		}
	}
	function keydown(event: KeyboardEvent) {
		const active = manager.activeFile && tabs.get(manager.activeFile);
		if (
			!active ||
			active.host.dialogs.busy ||
			globalDialogs.dialogs.busy ||
			event.defaultPrevented
		)
			return;
		// Leave host dialogs and the command palette's keyboard handling intact.
		if (document.querySelector(".prompt:not(.hide)")) return;
		const id = shortcutAction(event);
		if (!id || !active.actions[id]) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		void execute(id);
	}
	function open(
		input: DocumentInput,
		recovered?: RecoveryRecord,
		activate = true,
	) {
		if (disposed || input.signal?.aborted) return;
		const existing = input.uri && manager.getFile(input.uri, "uri");
		if (existing) {
			if (activate) existing.makeActive();
			return;
		}
		const outer = document.createElement("div");
		outer.style.cssText = "height:100%;width:100%;min-height:0;display:flex;";
		const shadow = outer.attachShadow({ mode: "open" });
		const css = document.createElement("link");
		css.rel = "stylesheet";
		css.href = assetBase + "styles.css";
		shadow.append(css);
		const removeObjectInteractions = installObjectInteractions(shadow);
		const mount = document.createElement("div");
		mount.className = "docs-root";
		shadow.append(mount);
		const EditorFile = acode.require("EditorFile");
		const tab = new EditorFile(input.name, {
			id: recovered?.id || recoveryId(),
			pinned: recovered?.pinned,
			uri: input.uri,
			// The plugin loads document content; Acode's custom tab shell is ready.
			text: "",
			type: "docs",
			content: outer,
			render: activate,
			hideQuickTools: true,
			persistInSession: false,
			tabIcon: documentIcon(input.name),
		});
		let dirty = !!recovered?.dirty || !input.uri,
			busy = false,
			closed = false;
		let saveAction: ((saveAs: boolean) => Promise<boolean>) | undefined;
		let pendingSave: Promise<boolean> | undefined;
		let tabGeneration = 0;
		const saveEvents = typeof tab.canSave === "boolean";
		let baseline: ArrayBuffer | undefined;
		const inputListeners = new Set<() => void>();
		const pages = new Set<() => void>();
		let destination = { uri: input.uri, name: input.name };
		let originalReadOnly = !!input.readOnly;
		let source: File | undefined = recovered ? input.file : undefined,
			capture: (() => Promise<RecoveryPayload>) | undefined;
		let mounted = false,
			recoveryGeneration = 0;
		const queue = checkpointQueue(async () => {
			if (!recovery || closed || busy || !source) return;
			const generation = recoveryGeneration;
			const payload = capture ? await capture() : recovered?.payload;
			if (closed || generation !== recoveryGeneration) return;
			const checkpointDirty = !destination.uri || (payload?.dirty ?? dirty);
			if (!checkpointDirty && !rememberFiles()) {
				await recovery.remove(tab.id);
				return;
			}
			await recovery.put({
				id: tab.id,
				...destination,
				order: manager.files.indexOf(tab),
				pinned: tab.pinned,
				readOnly: originalReadOnly,
				dirty: checkpointDirty,
				source,
				baseline: baseline ? new Blob([baseline]) : recovered?.baseline,
				payload,
			});
		}, recoveryError);
		const scrollChanged = () => queue.change();
		shadow.addEventListener("scroll", scrollChanged, true);
		const registry = createActionRegistry();
		const actions = registry.actions;
		const original = {
			save: tab.save,
			saveAs: tab.saveAs,
			hasUnsavedChanges: tab.hasUnsavedChanges,
			remove: tab.remove,
		};
		const native = createDialogs(
			acode,
			assetBase,
			() => !closed && manager.activeFile === tab,
			() => tabGeneration,
		);
		const save = (saveAs = false): Promise<boolean> => {
			if (pendingSave) return pendingSave;
			if (busy || closed || native.dialogs.busy) return Promise.resolve(false);
			pendingSave = Promise.resolve()
				.then(() => (closed ? false : (saveAction?.(saveAs) ?? false)))
				.catch(async (error) => {
					if (!closed) await native.dialogs.error(error);
					return false;
				})
				.finally(() => {
					pendingSave = undefined;
				});
			return pendingSave;
		};
		const saveListener = (event: import("./host/types").DocumentSaveEvent) => {
			event.respondWith(save(event.saveAs));
		};
		if (!saveEvents) {
			tab.save = () => save();
			tab.saveAs = () => save(true);
		}
		tab.hasUnsavedChanges = () => dirty;
		tab.remove = async (force, options) =>
			busy && !force ? false : original.remove.call(tab, force, options);
		const host: WorkspaceHost = {
			registerRun: (run) =>
				registerPresentation(tab, manager, run, (error) => {
					if (!closed) void native.dialogs.error(error);
				}),
			openPage: (title, mountPage, options) => {
				if (!host.isActive() || !page || page.isConnected)
					throw Error(
						"Close the current document page before opening another.",
					);
				const close = createDocumentPage(
					page,
					title,
					assetBase + "styles.css",
					(root, close) => {
						const cleanup = mountPage(root, close);
						return () => {
							cleanup();
							pages.delete(close);
						};
					},
					options,
				);
				pages.add(close);
				return close;
			},
			subscribeKeyboard: (listener) => {
				const keyboard = acode.require("keyboard");
				const show = () => listener(true),
					hide = () => listener(false);
				keyboard.on("keyboardShowStart", show);
				keyboard.on("keyboardShow", show);
				keyboard.on("keyboardHide", hide);
				return () => {
					keyboard.off("keyboardShowStart", show);
					keyboard.off("keyboardShow", show);
					keyboard.off("keyboardHide", hide);
				};
			},
			clipboard,
			registerQuickTools: (adapter) =>
				acode.registerQuickToolsAdapter?.(tab, {
					...adapter,
					getState: () => ({
						...adapter.getState(),
						busy: busy || adapter.getState().busy,
					}),
					subscribe: (listener) => {
						inputListeners.add(listener);
						const unsubscribe = adapter.subscribe(listener);
						return () => {
							inputListeners.delete(listener);
							unsubscribe();
						};
					},
				}) || (() => {}),
			// Provider write access only affects the destination, never editing.
			input: { ...input, readOnly: false },
			recovery: recovered?.payload,
			registerRecovery: (fn) => {
				capture = fn;
				queue.change();
				return () => {
					if (capture === fn) {
						capture = undefined;
						recoveryGeneration++;
					}
				};
			},
			recoveryChanged: () => {
				queue.change();
			},
			root: shadow,
			baseUrl: assetBase,
			assetUrl: async (path) => {
				const url = assetBase + path;
				return /^https?:/.test(url)
					? url
					: await acode.require("helpers").toInternalUri(url);
			},
			dialogs: native.dialogs,
			handleShortcut: keydown,
			isActive: () => !closed && manager.activeFile === tab,
			executeAction: async (id) => {
				if (!closed && manager.activeFile === tab) await execute(id);
			},
			haptic: usePreferences().haptic,
			getToolbar: registry.getToolbar,
			subscribeActions: registry.subscribeActions,
			readFile: (value) => readDocument(acode, value),
			read: async () => {
				let file = await readDocument(acode, input, (stat) => {
					if (stat.canWrite === false) originalReadOnly = true;
				});
				baseline = recovered?.baseline
					? await recovered.baseline.arrayBuffer()
					: await file.arrayBuffer();
				if (recovered?.uri) {
					try {
						const latest = await readDocument(acode, {
							name: recovered.name,
							uri: recovered.uri,
						});
						if (!sameBytes(await latest.arrayBuffer(), baseline)) {
							if (!recovered.dirty) {
								file = latest;
								baseline = await latest.arrayBuffer();
								host.recovery = undefined;
								recovered = undefined;
							} else {
								originalReadOnly = true;
								void native.dialogs.error(
									"The original file changed outside Acode. Your draft was recovered. Use Save As to keep both versions.",
								);
							}
						}
					} catch {
						originalReadOnly = true;
						void native.dialogs.error(
							"The original file is unavailable. Your recovered document is kept locally; use Save As to choose an accessible location.",
						);
					}
				}
				if (closed) throw new DOMException("Document closed", "AbortError");
				source = file;
				queue.change();
				return file;
			},
			setDirty: (value) => {
				value = value || !destination.uri;
				if (closed || dirty === value) return;
				dirty = value;
				tab.isUnsaved = value;
				queue.change();
				manager.emit?.("file-content-changed", tab);
			},
			registerActions: registry.registerActions,
			registerSave: (fn) => {
				if (saveEvents && !saveAction) tab.on("save", saveListener);
				saveAction = fn;
				const cleanup = host.registerActions({
					save: () => tab.save(),
					"save-as": () => tab.saveAs(),
				});
				return () => {
					if (saveAction === fn) {
						saveAction = undefined;
						if (saveEvents) tab.off("save", saveListener);
					}
					cleanup.dispose();
				};
			},
			open,
			save: async (serialize, saveAs = false, suggestedName) => {
				if (busy || closed) return;
				busy = true;
				inputListeners.forEach((listener) => listener());
				try {
					const generation = tabGeneration;
					const fs = acode.require("fsOperation");
					if (!saveAs && destination.uri && !originalReadOnly) {
						try {
							originalReadOnly =
								(await fs(destination.uri).stat()).canWrite === false;
						} catch {
							originalReadOnly = true;
						}
					}
					const extension = extensionOf(suggestedName || destination.name);
					const converting = extension !== extensionOf(destination.name);
					const selecting =
						saveAs || originalReadOnly || !destination.uri || converting;
					const selectionActive = () =>
						generation === tabGeneration && host.isActive();
					if (selecting && !selectionActive()) return;
					const chosen = selecting
						? await chooseSaveDestination(
								acode,
								native.dialogs,
								converting
									? destination.name.replace(/\.[^.]+$/, "") + "." + extension
									: originalReadOnly
										? copyName(destination.name)
										: destination.name,
								selectionActive,
							)
						: undefined;
					if (selecting && !chosen) return;
					if (converting && extensionOf(chosen?.name) !== extension)
						throw Error(
							`Save this document as .${extension} to keep its formatting and worksheets.`,
						);
					const target = chosen || destination;
					if (!target.uri || closed) return;
					if (originalReadOnly && target.uri === destination.uri)
						throw Error(
							"Choose a different name or folder to save a copy. The original file cannot be overwritten.",
						);
					const other = manager.getFile(target.uri, "uri");
					if (other && other !== tab)
						throw Error(
							"This destination is open in another tab. Close that tab or choose another name.",
						);
					const bytes = await serialize(target.name);
					if (closed || (selecting && !selectionActive())) return;
					if (!chosen && baseline) {
						let latest: ArrayBuffer;
						try {
							latest = await fs(target.uri).readFile();
						} catch {
							originalReadOnly = true;
							throw Error(
								"The original file is no longer accessible. Your edits are still here. Use Save As to keep them in another file.",
							);
						}
						if (!sameBytes(latest, baseline)) {
							originalReadOnly = true;
							throw Error(
								"This file changed outside the document tab. Your edits are still here. Use Save As to keep both versions.",
							);
						}
					}
					if (closed || (selecting && !selectionActive())) return;
					let uri = target.uri;
					if (chosen && !chosen.exists)
						uri =
							(await fs(chosen.folder).createFile(chosen.name, bytes)) ||
							chosen.uri;
					else {
						try {
							await fs(uri).writeFile(bytes);
						} catch (error) {
							if (!chosen && isFileAccessError(error)) {
								originalReadOnly = true;
								throw Error(
									"The original file can no longer be saved. Your edits are still here. Use Save As to keep them in another file.",
								);
							}
							throw error;
						}
					}
					if (closed) return;
					destination = { uri, name: target.name };
					originalReadOnly = false;
					tab.uri = uri;
					tab.filename = target.name;
					baseline = bytes.slice(0);
					recoveryGeneration++;
					queue.change();
					return { uri, name: target.name };
				} finally {
					busy = false;
					queue.change();
					inputListeners.forEach((listener) => listener());
				}
			},
		};
		const root = createRoot(mount);
		const switched = () => {
			tabGeneration++;
			if (host.isActive()) mountDocument();
			queue.change();
			void queue.flush();
			if (!host.isActive()) {
				native.cancelMenu();
				pages.forEach((close) => close());
			}
		};
		manager.on("switch-file", switched);
		const dispose = () => {
			if (closed) return;
			closed = true;
			recoveryGeneration++;
			queue.dispose();
			shadow.removeEventListener("scroll", scrollChanged, true);
			pages.forEach((close) => close());
			pages.clear();
			saveAction = undefined;
			if (saveEvents) tab.off("save", saveListener);
			tabs.delete(tab);
			native.dispose();
			root.unmount();
			removeObjectInteractions();
			registry.clear();
			Object.assign(tab, original);
			tab.off("close", onClose);
			manager.off("switch-file", switched);
		};
		const onClose = () => {
			dispose();
			if (recovery) void recovery.remove(tab.id).catch(recoveryError);
		};
		function mountDocument() {
			if (mounted || closed) return;
			mounted = true;
			root.render(
				<WorkspaceContext value={host}>
					<App />
				</WorkspaceContext>,
			);
		}
		tabs.set(tab, {
			dispose,
			flush: () => {
				queue.change();
				return queue.flush();
			},
			dirty: () => dirty,
			actions,
			host,
		});
		tab.on("close", onClose);
		tab.isUnsaved = dirty;
		if (activate) mountDocument();
		return tab;
	}
	acode.registerFileHandler(manifest.id, {
		extensions,
		handleFile: async (info) => {
			// Restoring selects an earlier tab, which must not cover this file.
			await restored;
			open({ ...info, signal: info.options.signal });
		},
	});
	document.addEventListener("keydown", keydown, true);
	const catalog = registerCommandCatalog(acode, execute, (error) => {
		void globalDialogs.dialogs.error(error);
	});
	const restored = (async () => {
		try {
			if (!recovery) return;
			const [records, active] = await Promise.all([
				recovery.list(),
				recovery.active(),
			]);
			if (disposed) return;
			for (const record of records.sort((a, b) => a.order - b.order)) {
				if (!record.dirty && !rememberFiles()) continue;
				let tab;
				if (record.source)
					tab = open(
						{
							name: record.name,
							uri: record.uri,
							readOnly: record.readOnly,
							file: createDocumentFile([record.source], record.name),
						},
						record,
						false,
					);
				else {
					// The stored bytes are gone (older iOS builds): reopen the original
					// file as a clean record, keeping its tab id, order and pin.
					if (record.dirty)
						void globalDialogs.dialogs.error(
							`Unsaved edits to ${record.name} could not be recovered.`,
						);
					const clean: RecoveryRecord | undefined =
						record.uri && rememberFiles()
							? { ...record, dirty: false, baseline: undefined, payload: undefined }
							: undefined;
					await (clean ? recovery.put(clean) : recovery.remove(record.id)).catch(
						recoveryError,
					);
					if (record.uri)
						tab = open(
							{ name: record.name, uri: record.uri, readOnly: record.readOnly },
							clean,
							false,
						);
				}
				if (tab && active === record.id && !interacted) tab.makeActive();
			}
		} catch (error) {
			recoveryError(error);
		} finally {
			restoring = false;
			document.removeEventListener("pointerdown", interaction, true);
			document.removeEventListener("keydown", interaction, true);
		}
	})();
	return {
		ready: Promise.all([catalog.ready, restored]).then(() => {}),
		destroy: async () => {
			await flushRecovery();
			if (
				recoveryFailed &&
				[...tabs.values()].some((entry) => entry.dirty()) &&
				!(await acode.require("confirm")(
					"Close Docs?",
					"Unsaved document edits will be discarded. Cancel to save them first.",
				))
			)
				throw Error("Save document changes before disabling Docs.");
			disposed = true;
			document.removeEventListener("pause", background);
			document.removeEventListener("visibilitychange", background);
			manager.off("switch-file", activeChanged);
			// Queued writes (e.g. a closed tab's removal) finish before the lease can pass on.
			await recovery?.close();
			removeIcons();
			document.removeEventListener("keydown", keydown, true);
			acode.unregisterFileHandler(manifest.id);
			catalog.dispose();
			globalDialogs.dispose();
			for (const [tab, entry] of [...tabs]) {
				entry.dispose();
				await tab.remove(true, { ignorePinned: true });
			}
		},
	};
}
function sameBytes(a: ArrayBuffer, b: ArrayBuffer) {
	if (a.byteLength !== b.byteLength) return false;
	const x = new Uint8Array(a),
		y = new Uint8Array(b);
	return x.every((value, index) => value === y[index]);
}

function extensionOf(name = "") {
	return name.split(".").pop()?.toLowerCase() ?? "";
}
