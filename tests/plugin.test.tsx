// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { openRecoveryStore } from "../src/recovery/store";
import { act, waitFor } from "@testing-library/react";
import { File as NodeFile, Blob as NodeBlob } from "node:buffer";
import type { Acode, EditorTab, WorkspaceHost } from "../src/host/types";
import { useHost } from "../src/host/WorkspaceContext";
import { actionLabels, internalActions } from "../src/host/actions";
import { initialize } from "../src/plugin";
const captured = vi.hoisted(() => ({ hosts: [] as WorkspaceHost[] }));
vi.mock("../src/App", () => ({
	default: () => {
		captured.hosts.push(useHost());
		return <div>Document</div>;
	},
}));
beforeEach(() => {
	captured.hosts = [];
	vi.stubGlobal("indexedDB", new IDBFactory());
	vi.stubGlobal("Worker", class {});
	vi.stubGlobal("File", NodeFile);
	vi.stubGlobal("Blob", NodeBlob);
});
afterEach(() => {
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});
function setup(saveEvents = false) {
	const readOnlyUris = new Set<string>();
	const disks = new Map<string, ArrayBuffer>([
		["file:///sample.pdf", new Uint8Array([1, 2, 3]).buffer],
	]);
	const write = vi.fn(async (uri: string, bytes: ArrayBuffer) => {
		disks.set(uri, bytes.slice(0));
	});
	const create = vi.fn(
		async (folder: string, name: string, bytes: ArrayBuffer) => {
			const uri = folder + "/" + name;
			await write(uri, bytes);
			return uri;
		},
	);
	const confirm = vi.fn(async () => true),
		prompt = vi.fn(async (): Promise<string | null> => "renamed.pdf");
	const select = vi.fn(async () => "overwrite"),
		alert = vi.fn(async () => {});
	const fileBrowser = vi.fn(async () => ({ url: "file:///folder" }));
	const settings = { value: { rememberFiles: true } };
	let handler: any;
	const commands = new Map<string, { exec(): void }>();
	const listeners = new Set<() => void>();
	const tabs: EditorTab[] = [],
		optionsList: Record<string, unknown>[] = [];
	const manager = {
		activeFile: undefined as EditorTab | undefined,
		emit: vi.fn(),
		files: tabs,
		on: vi.fn((_name, fn) => listeners.add(fn)),
		off: vi.fn((_name, fn) => listeners.delete(fn)),
		getFile: (uri: string) => tabs.find((tab) => tab.uri === uri),
	};
	window.editorManager = manager;
	class Tab {
		id: string = crypto.randomUUID();
		type = "docs";
		filename: string;
		uri?: string;
		isUnsaved = false;
		makeActive() {
			manager.activeFile = this as unknown as EditorTab;
			listeners.forEach((fn) => fn());
		}
		callbacks = new Map<string, Set<(event?: any) => void>>();
		save = vi.fn(async () => {});
		saveAs = vi.fn(async () => {});
		hasUnsavedChanges() {
			return false;
		}
		async remove() {
			for (const cb of this.callbacks.get("close") || []) cb();
			return true;
		}
		on(_name: string, fn: () => void) {
			if (!this.callbacks.has(_name)) this.callbacks.set(_name, new Set());
			this.callbacks.get(_name)!.add(fn);
		}
		off(_name: string, fn: () => void) {
			this.callbacks.get(_name)?.delete(fn);
		}
		constructor(name: string, options: Record<string, unknown>) {
			this.id = String(options.id ?? this.id);
			this.filename = name;
			this.uri = options.uri as string;
			if (saveEvents) {
				Object.defineProperty(this, "canSave", {
					get: () => !!this.callbacks.get("save")?.size,
				});
				const dispatch = async (saveAs: boolean) => {
					let response: Promise<boolean> | undefined;
					for (const callback of this.callbacks.get("save") || [])
						callback({
							target: this,
							saveAs,
							respondWith: (value: Promise<boolean>) => {
								response = value;
							},
						});
					return (await response) ?? false;
				};
				this.save = vi.fn(() => dispatch(false)) as any;
				this.saveAs = vi.fn(() => dispatch(true)) as any;
			}
			optionsList.push(options);
			document.body.append(options.content as HTMLElement);
			tabs.push(this as unknown as EditorTab);
			if (options.render !== false) this.makeActive();
		}
	}
	const api = {
		registerFileHandler: vi.fn((_id, options) => {
			handler = options.handleFile;
		}),
		unregisterFileHandler: vi.fn(),
		addCommand: vi.fn((command) => commands.set(command.name, command)),
		removeCommand: vi.fn((name) => commands.delete(name)),
		require: (name: string) =>
			({
				EditorFile: Tab,
				confirm,
				prompt,
				select,
				alert,
				fileBrowser,
				settings,
				fsOperation: (uri: string) => ({
					stat: async () => ({
						size: disks.get(uri)?.byteLength || 3,
						canWrite: !readOnlyUris.has(uri),
					}),
					readFile: async () =>
						(disks.get(uri) || new Uint8Array([1, 2, 3]).buffer).slice(0),
					writeFile: (bytes: ArrayBuffer) => write(uri, bytes),
					createFile: (name: string, bytes: ArrayBuffer) =>
						create(uri, name, bytes),
					exists: async () => disks.has(uri),
				}),
				Url: { join: (base: string, name: string) => base + "/" + name },
			})[name],
	} as unknown as Acode;
	const activate = (tab: EditorTab) => {
		manager.activeFile = tab;
		for (const fn of listeners) fn();
	};
	return {
		api,
		tabs,
		commands,
		disks,
		readOnlyUris,
		write,
		create,
		confirm,
		prompt,
		select,
		alert,
		fileBrowser,
		settings,
		manager,
		optionsList,
		activate,
		open: async (
			uri = "file:///sample.pdf",
			readOnly = false,
			name = "sample.pdf",
		) => {
			await act(async () => handler({ name, uri, readOnly, options: {} }));
			return captured.hosts.at(-1)!;
		},
	};
}
it("routes palette actions and shortcuts only to the active document and hides quicktools until a direct editor connects", async () => {
	const env = setup(),
		plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const first = await env.open(),
		second = await env.open("file:///other.pdf");
	await env.open("file:///sample.pdf");
	expect(env.optionsList).toHaveLength(2);
	expect(window.editorManager.activeFile?.uri).toBe("file:///sample.pdf");
	await env.open("file:///other.pdf");
	const one = vi.fn(),
		two = vi.fn(),
		undo = vi.fn();
	expect(env.optionsList.every((options) => options.text === "")).toBe(true);
	first.registerActions({ find: one, undo });
	second.registerActions({ find: two });
	expect(first.root).not.toBe(second.root);
	expect(
		env.optionsList.every(
			(options) => options.tabIcon === "acode-docs-pdf-icon",
		),
	).toBe(true);
	const iconStyle = [...document.head.querySelectorAll("style")].find((style) =>
		style.textContent.includes(".acode-docs-pdf-icon::before"),
	);
	expect(iconStyle?.textContent).toContain("data:image/svg+xml,");
	const decoded = decodeURIComponent(iconStyle!.textContent);
	for (const icon of [
		"file-type-pdf",
		"file-spreadsheet",
		"file-text",
		"presentation",
	])
		expect(decoded).toContain(`icon-tabler-${icon}`);
	for (const ext of ["pdf", "docx", "xlsx", "csv", "tsv", "pptx"])
		for (const list of ["#file-browser", ".file-tree"])
			expect(decoded).toContain(
				`${list} [data-type="file"][data-name$=".${ext}" i] > span:first-child`,
			);
	for (const extension of ["pdf", "docx", "xlsx", "pptx"])
		expect(iconStyle?.textContent).toContain(
			`.file.file_type_${extension}::before`,
		);
	expect(
		env.optionsList.every((options) => options.hideQuickTools === true),
	).toBe(true);
	env.commands.get("docs-find")!.exec();
	expect(two).toHaveBeenCalledTimes(1);
	expect(one).not.toHaveBeenCalled();
	const staleCommand = env.commands.get("docs-find")!;
	env.activate(env.tabs[0]);
	staleCommand.exec();
	expect(one).toHaveBeenCalledTimes(1);
	const event = new KeyboardEvent("keydown", {
		key: "z",
		ctrlKey: true,
		bubbles: true,
		cancelable: true,
		composed: true,
	});
	first.root.querySelector("div")!.dispatchEvent(event);
	expect(event.defaultPrevented).toBe(true);
	expect(undo).toHaveBeenCalledOnce();
	const code = { type: "editor" } as EditorTab;
	env.activate(code);
	staleCommand.exec();
	expect(one).toHaveBeenCalledTimes(1);
	expect(env.commands.has("docs-find")).toBe(true);
	const codeEvent = new KeyboardEvent("keydown", {
		key: "z",
		ctrlKey: true,
		bubbles: true,
		cancelable: true,
	});
	document.dispatchEvent(codeEvent);
	expect(codeEvent.defaultPrevented).toBe(false);
	expect([...env.commands.keys()].sort()).toEqual(
		Object.keys(actionLabels)
			.filter((id) => !internalActions.has(id))
			.map((id) => "docs-" + id)
			.sort(),
	);
	await act(() => plugin.destroy());
	expect(env.commands.size).toBe(0);
	expect(iconStyle?.isConnected).toBe(false);
	expect(env.manager.on).toHaveBeenCalledTimes(3);
	for (const [name, handler] of vi.mocked(env.manager.on).mock.calls)
		expect(env.manager.off).toHaveBeenCalledWith(name, handler);
});
it.each([
	"pdf",
	"docx",
	"dotx",
	"pptx",
	"ppsx",
	"potx",
	"xlsx",
	"xls",
	"ods",
	"csv",
	"tsv",
])(
	"opens a read-only %s intent with an editable workspace",
	async (extension) => {
		const env = setup();
		const plugin = await initialize(env.api, "file:///plugins/docs/");
		await plugin.ready;
		const host = await env.open(
			`content://shared/report.${extension}`,
			true,
			`report.${extension}`,
		);
		expect(host.input.readOnly).toBe(false);
		await act(() => plugin.destroy());
	},
);
it("saves a read-only source as a copy, then saves and recovers the writable destination", async () => {
	const env = setup(true);
	const plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const host = await env.open("file:///sample.pdf", true);
	await host.read();
	const original = env.disks.get("file:///sample.pdf")!.slice(0);
	const bytes = new Uint8Array([8, 9]).buffer;
	host.setDirty(true);
	host.registerSave(async (saveAs) => {
		const result = await host.save(async () => bytes, saveAs);
		if (result) host.setDirty(false);
		return !!result;
	});
	expect(await env.tabs[0].save()).toBe(true);
	expect(env.prompt).toHaveBeenCalledWith(
		"Enter file name",
		"sample (copy).pdf",
		"filename",
		expect.anything(),
	);
	expect(env.disks.get("file:///sample.pdf")).toEqual(original);
	expect(env.tabs[0].filename).toBe("renamed.pdf");
	expect(env.tabs[0].hasUnsavedChanges()).toBe(false);
	expect(await env.tabs[0].save()).toBe(true);
	expect(env.prompt).toHaveBeenCalledOnce();
	expect(env.write).toHaveBeenLastCalledWith(
		"file:///folder/renamed.pdf",
		bytes,
	);
	await act(() => plugin.destroy());
	const store = await openRecoveryStore();
	expect((await store.list())[0]).toMatchObject({
		uri: "file:///folder/renamed.pdf",
		readOnly: false,
		dirty: false,
	});
	store.close();
});
it("detects a directly opened non-writable file and preserves its draft when copy selection is cancelled", async () => {
	const env = setup();
	env.readOnlyUris.add("file:///sample.pdf");
	const plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const host = await env.open();
	await host.read();
	expect(host.input.readOnly).toBe(false);
	host.setDirty(true);
	env.prompt.mockResolvedValueOnce(null);
	const serialize = vi.fn(async () => new Uint8Array([4]).buffer);
	expect(await host.save(serialize)).toBeUndefined();
	expect(serialize).not.toHaveBeenCalled();
	expect(env.write).not.toHaveBeenCalled();
	expect(env.tabs[0].hasUnsavedChanges()).toBe(true);
	expect(env.tabs[0].uri).toBe("file:///sample.pdf");
	await act(() => plugin.destroy());
});
it("offers saving a copy when write permission is revoked without discarding changes", async () => {
	const env = setup();
	const plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const host = await env.open();
	await host.read();
	host.setDirty(true);
	env.write.mockRejectedValueOnce(
		Object.assign(Error("Permission denied"), { code: "EACCES" }),
	);
	const serialize = async () => new Uint8Array([5]).buffer;
	await expect(host.save(serialize)).rejects.toThrow("Use Save As");
	expect(env.tabs[0].hasUnsavedChanges()).toBe(true);
	expect(await host.save(serialize)).toMatchObject({
		uri: "file:///folder/renamed.pdf",
	});
	expect(env.disks.get("file:///sample.pdf")).toEqual(
		new Uint8Array([1, 2, 3]).buffer,
	);
	await act(() => plugin.destroy());
});
it("prevents a copy from targeting its read-only original", async () => {
	const env = setup();
	const plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const host = await env.open("file:///folder/renamed.pdf", true);
	await host.read();
	const serialize = vi.fn(async () => new ArrayBuffer(1));
	await expect(host.save(serialize)).rejects.toThrow(
		"different name or folder",
	);
	expect(serialize).not.toHaveBeenCalled();
	expect(env.write).not.toHaveBeenCalled();
	await act(() => plugin.destroy());
});
it("guards toolbar dispatch by its owning tab and shares availability, errors and cleanup with commands", async () => {
	const env = setup(),
		plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const first = await env.open(),
		second = await env.open("file:///other.pdf");
	const one = vi.fn(),
		two = vi.fn();
	const listener = vi.fn();
	const unsubscribe = first.subscribeActions(listener);
	const oldCleanup = first.registerActions(
		{ find: one },
		{
			find: { label: "Find", icon: "search", order: 0 },
		},
	);
	second.registerActions({ find: two });
	await first.executeAction("find");
	expect(one).not.toHaveBeenCalled();
	expect(two).not.toHaveBeenCalled();
	await second.executeAction("find");
	expect(two).toHaveBeenCalledOnce();
	env.activate(env.tabs[0]);
	await first.executeAction("find");
	expect(one).toHaveBeenCalledOnce();
	const cleanup = first.registerActions(
		{ find: one },
		{
			find: { label: "Find", icon: "search", order: 0, disabled: true },
		},
	);
	oldCleanup.dispose();
	expect(first.getToolbar()[0].disabled).toBe(true);
	await first.executeAction("find");
	env.commands.get("docs-find")!.exec();
	document.dispatchEvent(
		new KeyboardEvent("keydown", {
			key: "f",
			ctrlKey: true,
			bubbles: true,
			cancelable: true,
		}),
	);
	expect(one).toHaveBeenCalledOnce();
	cleanup.dispose();
	expect(first.getToolbar()).toEqual([]);
	first.registerActions({
		find: () => {
			throw Error("Toolbar failure");
		},
	});
	await first.executeAction("find");
	expect(env.alert).toHaveBeenCalledWith("Docs", "Toolbar failure");
	env.activate({ type: "editor" } as EditorTab);
	await first.executeAction("find");
	expect(env.alert).toHaveBeenCalledOnce();
	expect(listener).toHaveBeenCalled();
	unsubscribe();
	await act(() => plugin.destroy());
	expect(first.getToolbar()).toEqual([]);
	await second.executeAction("find");
	expect(two).toHaveBeenCalledOnce();
});
it("saves originals without a prompt and updates Save As destination and baseline", async () => {
	const env = setup(),
		plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const host = await env.open();
	await host.read();
	host.setDirty(true);
	host.setDirty(true);
	expect(env.manager.emit).toHaveBeenCalledExactlyOnceWith(
		"file-content-changed",
		env.tabs[0],
	);
	const bytes = new Uint8Array([4, 5]).buffer;
	const result = await host.save(async (name) => {
		expect(name).toBe("sample.pdf");
		return bytes;
	});
	expect(result).toEqual({ uri: "file:///sample.pdf", name: "sample.pdf" });
	expect(env.confirm).not.toHaveBeenCalled();
	expect(env.prompt).not.toHaveBeenCalled();
	const renamed = await host.save(async () => bytes, true);
	expect(renamed).toEqual({
		uri: "file:///folder/renamed.pdf",
		name: "renamed.pdf",
	});
	expect(env.tabs[0].filename).toBe("renamed.pdf");
	expect(env.tabs[0].uri).toBe(renamed?.uri);
	await host.save(async (name) => {
		expect(name).toBe("renamed.pdf");
		return new Uint8Array([6]).buffer;
	});
	expect(env.write).toHaveBeenLastCalledWith(
		"file:///folder/renamed.pdf",
		new Uint8Array([6]).buffer,
	);
	expect(env.prompt).toHaveBeenCalledOnce();
	await act(() => plugin.destroy());
});
it("keeps dirty state and destination on cancellation, write failure, and external edits", async () => {
	const env = setup(),
		plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const host = await env.open();
	await host.read();
	host.setDirty(true);
	const serialize = vi.fn(async () => new Uint8Array([7]).buffer);
	env.prompt.mockResolvedValueOnce(null);
	expect(await host.save(serialize, true)).toBeUndefined();
	expect(serialize).not.toHaveBeenCalled();
	env.write.mockRejectedValueOnce(Error("Disk full"));
	host.registerSave(async () => {
		const result = await host.save(serialize);
		if (result) host.setDirty(false);
		return !!result;
	});
	await env.tabs[0].save();
	expect(env.alert).toHaveBeenCalledWith("Docs", "Disk full");
	expect(env.tabs[0].hasUnsavedChanges()).toBe(true);
	expect(env.tabs[0].uri).toBe("file:///sample.pdf");
	env.disks.set("file:///sample.pdf", new Uint8Array([9]).buffer);
	await expect(host.save(serialize)).rejects.toThrow(/changed outside/);
	await act(() => plugin.destroy());
});
it("uses native overwrite or rename and releases tab actions on close", async () => {
	const env = setup(),
		plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const host = await env.open();
	env.disks.set("file:///folder/renamed.pdf", new Uint8Array([1]).buffer);
	env.select.mockResolvedValueOnce("rename");
	env.prompt
		.mockResolvedValueOnce("renamed.pdf")
		.mockResolvedValueOnce("final.pdf");
	expect(
		(await host.save(async () => new Uint8Array([2]).buffer, true))?.name,
	).toBe("final.pdf");
	expect(env.select).toHaveBeenCalled();
	const action = vi.fn();
	host.registerActions({ find: action });
	const command = env.commands.get("docs-find")!;
	await act(() => env.tabs[0].remove());
	command.exec();
	expect(action).not.toHaveBeenCalled();
	expect(env.commands.has("docs-find")).toBe(true);
	await act(() => plugin.destroy());
});
it("does not serialize or clear dirty state after cancellation at the overwrite dialog", async () => {
	const env = setup(),
		plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const host = await env.open();
	host.setDirty(true);
	env.disks.set("file:///folder/renamed.pdf", new Uint8Array([1]).buffer);
	env.select.mockRejectedValueOnce(undefined);
	const serialize = vi.fn(async () => new Uint8Array([2]).buffer);
	expect(await host.save(serialize, true)).toBeUndefined();
	expect(serialize).not.toHaveBeenCalled();
	expect(env.tabs[0].hasUnsavedChanges()).toBe(true);
	await act(() => plugin.destroy());
});

it("makes zero host command changes during local toolbar, busy, save, selection, mode and tab updates", async () => {
	const env = setup(),
		plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const additions = vi.mocked(env.api.addCommand!).mock.calls.length;
	const first = await env.open(),
		second = await env.open("file:///other.pdf");
	const run = vi.fn();
	const handle = first.registerActions(
		{ pen: run },
		{ pen: { label: "Draw", icon: "pen", order: 1 } },
	);
	const handler = first.getToolbar();
	const listener = vi.fn();
	const unsubscribe = first.subscribeActions(listener);
	handle.updateToolbar({ pen: { label: "Draw", icon: "pen", order: 1 } });
	expect(first.getToolbar()).toBe(handler);
	expect(listener).not.toHaveBeenCalled();
	for (let i = 0; i < 20; i++) {
		handle.updateToolbar({
			pen: {
				label: "Draw " + i,
				icon: "pen",
				order: 1,
				pressed: !!(i % 2),
				disabled: !!(i % 3),
			},
		});
		env.activate(env.tabs[i % 2]);
		await first.executeAction("pen");
		first.setDirty(!!(i % 2));
	}
	const save = first.registerSave(async () => {
		const result = await first.save(async () => new Uint8Array([4, 5]).buffer);
		if (result) first.setDirty(false);
		return !!result;
	});
	env.activate(env.tabs[0]);
	await env.tabs[0].save();
	save();
	const mode = second.registerActions({ format: () => {} });
	mode.dispose();
	env.activate({ type: "editor" } as EditorTab);
	env.commands.get("docs-format")!.exec();
	handle.dispose();
	unsubscribe();
	await act(() => env.tabs[1].remove(true));
	expect(env.api.addCommand).toHaveBeenCalledTimes(additions);
	expect(env.api.removeCommand).not.toHaveBeenCalled();
	await act(() => plugin.destroy());
	expect(env.api.removeCommand).toHaveBeenCalledTimes(additions);
});

it("uses a stable save event without overriding host methods and routes aliases/shortcuts to their tab", async () => {
	const env = setup(true),
		plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const one = await env.open(),
		two = await env.open("file:///other.pdf");
	const originals = env.tabs.map((tab) => [tab.save, tab.saveAs]);
	const first = vi.fn(async () => true),
		second = vi.fn(async () => true);
	const off = one.registerSave(first);
	two.registerSave(second);
	expect(env.tabs[0].save).toBe(originals[0][0]);
	expect(env.tabs[1].saveAs).toBe(originals[1][1]);
	expect(env.tabs[0].canSave).toBe(true);
	const added = vi.mocked(env.api.addCommand!).mock.calls.length;
	env.activate(env.tabs[0]);
	await one.executeAction("save-as");
	expect(first).toHaveBeenLastCalledWith(true);
	env.activate(env.tabs[1]);
	document.dispatchEvent(
		new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true }),
	);
	await vi.waitFor(() => expect(second).toHaveBeenCalledWith(false));
	env.commands.get("docs-save-as")!.exec();
	await vi.waitFor(() => expect(second).toHaveBeenCalledWith(true));
	env.activate({ type: "editor" } as EditorTab);
	env.commands.get("docs-save")!.exec();
	await Promise.resolve();
	expect(first).toHaveBeenCalledOnce();
	expect(second).toHaveBeenCalledTimes(2);
	off();
	off();
	expect(env.tabs[0].canSave).toBe(false);
	expect(await env.tabs[0].save()).toBe(false);
	expect(env.api.addCommand).toHaveBeenCalledTimes(added);
	expect(env.api.removeCommand).not.toHaveBeenCalled();
	await act(() => plugin.destroy());
	expect(env.tabs[1].canSave).toBe(false);
});

it.each([false, true])(
	"returns cancellation/failure/success and shares pending saves (events=%s)",
	async (events) => {
		const env = setup(events),
			plugin = await initialize(env.api, "file:///plugins/docs/");
		await plugin.ready;
		const host = await env.open();
		await host.read();
		host.setDirty(true);
		const save = vi.fn(async (as: boolean) => {
			const result = await host.save(
				async () => new Uint8Array([8]).buffer,
				as,
			);
			if (result) host.setDirty(false);
			return !!result;
		});
		host.registerSave(save);
		env.prompt.mockResolvedValueOnce(null);
		expect(await env.tabs[0].saveAs()).toBe(false);
		expect(env.tabs[0].isUnsaved).toBe(true);
		env.write.mockRejectedValueOnce(Error("Disk full"));
		expect(await env.tabs[0].save()).toBe(false);
		expect(env.alert).toHaveBeenCalledOnce();
		expect(env.tabs[0].isUnsaved).toBe(true);
		let finish!: () => void;
		env.write.mockImplementationOnce(
			async () =>
				new Promise<void>((resolve) => {
					finish = resolve;
				}),
		);
		const saving = env.tabs[0].save(),
			repeated = env.tabs[0].saveAs();
		await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
		expect(save).toHaveBeenCalledTimes(3);
		finish();
		expect(await saving).toBe(true);
		expect(await repeated).toBe(true);
		expect(env.tabs[0].isUnsaved).toBe(false);
		await act(() => plugin.destroy());
	},
);

it("cancels Save As after switching away and back, including during serialization", async () => {
	const env = setup(true),
		plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const host = await env.open(),
		other = await env.open("file:///other.pdf");
	env.activate(env.tabs[0]);
	host.setDirty(true);
	env.prompt.mockImplementationOnce(async () => {
		env.activate(env.tabs[1]);
		env.activate(env.tabs[0]);
		return "stale.pdf";
	});
	expect(await host.save(async () => new ArrayBuffer(1), true)).toBeUndefined();
	expect(
		await host.save(async () => {
			env.activate(env.tabs[1]);
			env.activate(env.tabs[0]);
			return new ArrayBuffer(1);
		}, true),
	).toBeUndefined();
	expect(env.write).not.toHaveBeenCalled();
	expect(env.tabs[0].uri).toBe("file:///sample.pdf");
	expect(env.tabs[0].isUnsaved).toBe(true);
	await act(() => plugin.destroy());
});

it("keeps an in-flight write bound to its original tab and destination", async () => {
	const env = setup(true),
		plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const host = await env.open();
	await host.read();
	await env.open("file:///other.pdf");
	env.activate(env.tabs[0]);
	let finish!: () => void;
	env.write.mockImplementationOnce(
		async () =>
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
	);
	const saving = host.save(async () => new Uint8Array([8]).buffer, true);
	await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
	env.activate(env.tabs[1]);
	finish();
	expect(await saving).toMatchObject({ uri: "file:///folder/renamed.pdf" });
	expect(env.tabs[0].uri).toBe("file:///folder/renamed.pdf");
	expect(env.tabs[1].uri).toBe("file:///other.pdf");
	await act(() => plugin.destroy());
});

it("restores dirty document shells and drafts lazily across plugin restart, then forgets an explicitly closed tab", async () => {
	const env = setup();
	const plugin = await initialize(env.api, "file:///plugins/docs/");
	await plugin.ready;
	const first = await env.open();
	await first.read();
	first.setDirty(true);
	first.registerRecovery!(async () => ({
		version: 1,
		kind: "pdf",
		dirty: true,
		value: { annotation: "unsaved text" },
	}));
	const second = await env.open("file:///second.pdf");
	await second.read();
	second.registerRecovery!(async () => ({
		version: 1,
		kind: "pdf",
		value: { page: 2 },
	}));
	env.activate(env.tabs[0]);
	// A later UI notification cannot relabel the captured content as saved.
	first.setDirty(false);
	await act(() => plugin.destroy());
	expect(env.confirm).not.toHaveBeenCalled();
	const before = captured.hosts.length,
		next = setup();
	let restored!: Awaited<ReturnType<typeof initialize>>;
	await act(async () => {
		restored = await initialize(next.api, "file:///plugins/docs/");
		await restored.ready;
	});
	expect(next.tabs).toHaveLength(2);
	expect(next.tabs[0].id).toBe(env.tabs[0].id);
	expect(next.tabs[0].isUnsaved).toBe(true);
	expect(captured.hosts).toHaveLength(before + 1);
	expect(captured.hosts.at(-1)?.recovery?.value).toEqual({
		annotation: "unsaved text",
	});
	const active = next.manager.activeFile;
	await next.open("file:///sample.pdf");
	expect(next.tabs).toHaveLength(2);
	await act(async () => next.activate(next.tabs[1]));
	expect(captured.hosts).toHaveLength(before + 2);
	expect(captured.hosts.at(-1)?.recovery?.value).toEqual({ page: 2 });
	await act(() => active!.remove());
	await act(() => restored.destroy());
	const store = await openRecoveryStore();
	await waitFor(async () =>
		expect((await store.list()).map((tab) => tab.uri)).toEqual([
			"file:///second.pdf",
		]),
	);
	store.close();
});

it.each([
	["a new document", "file:///shared.pdf", 2],
	["a document that has a draft", "file:///sample.pdf", 1],
])("keeps %s in front when it opens while earlier tabs are restored", async (_, uri, count) => {
	const store = await openRecoveryStore();
	const source = new Blob([new Uint8Array([1, 2, 3])]);
	await store.put({
		id: "draft",
		name: "sample.pdf",
		uri: "file:///sample.pdf",
		order: 0,
		dirty: true,
		source,
		baseline: source,
		payload: { version: 1, kind: "pdf", value: { annotation: "kept" } },
	});
	await store.setActive("draft");
	store.close();
	const env = setup();
	const plugin = await initialize(env.api, "file:///plugins/docs/");
	await env.open(uri);
	await act(() => plugin.ready);
	expect(env.manager.activeFile?.uri).toBe(uri);
	expect(env.tabs).toHaveLength(count);
	expect(env.tabs.find((tab) => tab.id === "draft")?.isUnsaved).toBe(true);
	await act(() => plugin.destroy());
});

it("retains drafts with Remember files off, leaves code tabs selected, and keeps missing-source recovery intact", async () => {
	const store = await openRecoveryStore();
	const source = new Blob([new Uint8Array([1, 2, 3])]);
	for (const dirty of [false, true])
		await store.put({
			id: dirty ? "draft" : "clean",
			name: "sample.pdf",
			uri: dirty ? "file:///missing.pdf" : "file:///sample.pdf",
			order: dirty ? 1 : 0,
			dirty,
			source,
			baseline: source,
			payload: { version: 1, kind: "pdf", value: { annotation: "kept" } },
		});
	await store.setActive("code");
	store.close();
	const env = setup();
	env.settings.value.rememberFiles = false;
	const code = {
		id: "code",
		type: "editor",
		uri: "file:///code.ts",
	} as EditorTab;
	env.tabs.push(code);
	env.manager.activeFile = code;
	let plugin!: Awaited<ReturnType<typeof initialize>>;
	await act(async () => {
		plugin = await initialize(env.api, "file:///plugins/docs/");
		await plugin.ready;
	});
	expect(env.tabs.map((tab) => tab.id)).toEqual(["code", "draft"]);
	expect(env.manager.activeFile).toBe(code);
	expect(captured.hosts).toHaveLength(0);
	await act(async () => env.activate(env.tabs[1]));
	const host = captured.hosts.at(-1)!;
	// Simulate revoked SAF access without changing the preserved source/checkpoint.
	const originalRequire = env.api.require;
	env.api.require = ((name: string) =>
		name === "fsOperation"
			? () => ({
					stat: async () => {
						throw Error("Permission revoked");
					},
				})
			: (originalRequire as any)(name)) as any;
	expect(new Uint8Array(await (await host.read()).arrayBuffer())).toEqual(
		new Uint8Array([1, 2, 3]),
	);
	expect(env.alert).toHaveBeenCalledWith(
		expect.any(String),
		expect.stringContaining("use Save As"),
	);
	expect(host.recovery?.value).toEqual({ annotation: "kept" });
	await act(() => plugin.destroy());
	const remaining = await openRecoveryStore();
	expect(
		(await remaining.list()).find((record) => record.id === "draft")?.dirty,
	).toBe(true);
	remaining.close();
});
