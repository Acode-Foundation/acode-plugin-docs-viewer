// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceContext } from "../src/host/WorkspaceContext";
import { createActionRegistry } from "../src/host/actionRegistry";
import type { WorkspaceHost } from "../src/host/types";
import type { EditorSession, EditorState } from "../src/engines/types";
import DirectWord from "../src/engines/DirectWord";

const opened = vi.hoisted(
	() => [] as Array<EditorSession & { state: EditorState; publish(): void }>,
);
vi.mock("../src/engines/wordPolicy", () => ({
	wordReadOnlyReason: async () => undefined,
}));
vi.mock("../src/engines/frameSession", () => ({
	FrameSession: class {
		state: EditorState = {
			revision: 0,
			busy: false,
			readOnly: false,
			fontSize: 12,
			capabilities: {
				format: { enabled: true },
				bold: { enabled: true, selected: "mixed" },
				italic: { enabled: true, selected: false },
				"bullet-list": { enabled: true },
			},
		};
		ready = Promise.resolve();
		listeners = new Set<() => void>();
		constructor() {
			opened.push(this);
		}
		getState = () => this.state;
		subscribe = (fn: () => void) => {
			this.listeners.add(fn);
			return () => this.listeners.delete(fn);
		};
		publish = () => {
			for (const fn of this.listeners) fn();
		};
		captureSelection = vi.fn(async () => ({
			revision: this.state.revision,
			value: { from: 4, to: 8, bold: false, size: 12 },
		}));
		restoreSelection = vi.fn(async () => {});
		execute = vi.fn(async () => {});
		serialize = vi.fn(async (_name: string, revision: number) => ({
			revision,
			bytes: new ArrayBuffer(1),
		}));
		dispose = vi.fn(() => this.listeners.clear());
	},
}));
vi.mock("../src/App", () => ({
	Loading: () => <span>Opening</span>,
	Message: ({ text }: { text: string }) => <span>{text}</span>,
}));
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	opened.length = 0;
});

async function setup() {
	const registry = createActionRegistry();
	const outer = document.createElement("div"),
		root = outer.attachShadow({ mode: "open" }),
		mount = document.createElement("div");
	root.append(mount);
	document.body.append(outer);
	let save!: (saveAs: boolean) => Promise<void>;
	const unregister = vi.fn();
	let resolveSelect!: (value: string | null) => void;
	const select = vi.fn(
		() =>
			new Promise<string | null>((resolve) => {
				resolveSelect = resolve;
			}),
	);
	const host = {
		...registry,
		root,
		input: { name: "simple.docx" },
		assetUrl: async () => "https://localhost/engines/word.html",
		isActive: () => true,
		setDirty: vi.fn(),
		registerSave: vi.fn((fn) => {
			save = fn;
			return unregister;
		}),
		save: vi.fn(async (serialize) => {
			await serialize("current.docx");
			return { name: "current.docx", uri: "current" };
		}),
		dialogs: {
			select,
			prompt: vi.fn(async () => null),
			fields: vi.fn(),
			error: vi.fn(),
		},
	} as unknown as WorkspaceHost;
	const file = {
		name: "simple.docx",
		arrayBuffer: async () => new ArrayBuffer(1),
	} as File;
	const view = render(
		<WorkspaceContext value={host}>
			<DirectWord file={file} />
		</WorkspaceContext>,
		{ container: mount },
	);
	await waitFor(() => expect(registry.getToolbar()).toHaveLength(4));
	return {
		view,
		host,
		registry,
		save: (as = false) => save(as),
		unregister,
		session: opened.at(-1)!,
		choose: (value: string | null) => resolveSelect(value),
	};
}

async function openFormat(f: Awaited<ReturnType<typeof setup>>) {
	let action: unknown;
	await act(async () => {
		action = f.registry.actions.format?.();
	});
	expect(f.host.dialogs.select).toHaveBeenCalled();
	return { done: () => action };
}
async function applyFormat(
	f: Awaited<ReturnType<typeof setup>>,
	changes: { size?: string } | null,
) {
	const action = await openFormat(f);
	await act(async () => {
		f.choose(changes?.size || null);
	});
	await act(async () => {
		await action.done();
	});
}

it("preserves selection across native dialogs and uses current revisions with one Save registration", async () => {
	const a = await setup(),
		b = await setup();
	await act(async () => {
		await a.registry.actions.bold?.();
	});
	expect(a.session.execute).toHaveBeenCalledWith("bold", undefined);
	expect(a.registry.getToolbar().find((t) => t.id === "bold")?.pressed).toBe(
		"mixed",
	);
	await applyFormat(a, { size: "16" });
	expect(a.host.dialogs.prompt).not.toHaveBeenCalled();
	expect(a.session.restoreSelection).toHaveBeenCalledWith({
		revision: 0,
		value: { from: 4, to: 8, bold: false, size: 12 },
	});
	expect(a.session.execute).toHaveBeenCalledWith("format", {
		size: 16,
	});
	expect(b.session.execute).not.toHaveBeenCalled();
	await act(async () => {
		a.session.state = {
			...a.session.state,
			revision: 3,
			capabilities: {
				...a.session.state.capabilities,
				"bullet-list": { enabled: true, selected: true },
			},
		};
		a.session.publish();
	});
	expect(
		a.registry.getToolbar().find((t) => t.id === "bullet-list")?.pressed,
	).toBe(true);
	await act(async () => {
		await a.save(true);
	});
	expect(a.session.serialize).toHaveBeenCalledWith("current.docx", 3);
	expect(a.host.setDirty).toHaveBeenLastCalledWith(false);
	expect(a.host.registerSave).toHaveBeenCalledTimes(1);
	a.view.unmount();
	expect(a.session.dispose).toHaveBeenCalledOnce();
	expect(a.unregister).toHaveBeenCalledOnce();
	expect(a.registry.getToolbar()).toEqual([]);
});

it("cancels formatting without changes and removes stale controls during processing", async () => {
	const f = await setup();
	await applyFormat(f, null);
	expect(f.session.execute).not.toHaveBeenCalled();
	await act(async () => {
		f.session.state = { ...f.session.state, busy: true };
		f.session.publish();
	});
	expect(f.registry.getToolbar().every((t) => t.disabled)).toBe(true);
	await act(async () => {
		await f.registry.actions.format?.();
	});
	expect(f.host.dialogs.select).toHaveBeenCalledTimes(1);
});

it("assigns a verified image MIME type to SAF bytes before passing them to the engine", async () => {
	const f = await setup();
	const read = vi.fn();
	vi.stubGlobal(
		"FileReader",
		class {
			onload?: () => void;
			result = "data:image/png;base64,cG5n";
			readAsDataURL(blob: Blob) {
				read(blob.type);
				this.onload?.();
			}
		},
	);
	vi.stubGlobal(
		"Image",
		class {
			onload?: () => void;
			naturalWidth = 80;
			naturalHeight = 40;
			set src(_value: string) {
				this.onload?.();
			}
		},
	);
	f.host.dialogs.pickFile = vi.fn(async () => ({
		uri: "image",
		name: "test.png",
	}));
	f.host.readFile = vi.fn(
		async () =>
			({
				name: "test.png",
				size: 8,
				type: "application/octet-stream",
				arrayBuffer: async () =>
					new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]).buffer,
			}) as File,
	);
	await act(async () => {
		f.session.state.capabilities.image = { enabled: true };
		f.session.publish();
		await f.registry.actions.image?.();
	});
	expect(read).toHaveBeenCalledWith("image/png");
	expect(f.session.execute).toHaveBeenCalledWith("image", {
		src: "data:image/png;base64,cG5n",
		size: { width: 80, height: 40 },
	});
});

it("exposes danger deletion only for a removable object and rejects a dialog result after tab switching", async () => {
	const f = await setup();
	await act(async () => {
		f.session.state.capabilities["delete-object"] = { enabled: true };
		f.session.state = { ...f.session.state };
		f.session.publish();
	});
	expect(
		f.registry.getToolbar().find((t) => t.id === "delete-object"),
	).toMatchObject({ tone: "danger", disabled: false });
	await act(async () => {
		await f.registry.actions["delete-object"]?.();
	});
	expect(f.session.execute).toHaveBeenCalledWith(
		"delete-object",
		expect.objectContaining({ revision: 0 }),
	);
	await act(async () => {
		delete f.session.state.capabilities["delete-object"];
		f.session.state = { ...f.session.state };
		f.session.publish();
	});
	expect(
		f.registry.getToolbar().find((t) => t.id === "delete-object"),
	).toBeUndefined();
	const action = await openFormat(f);
	f.host.isActive = () => false;
	await act(async () => {
		f.choose("custom");
	});
	await act(async () => {
		await action.done();
	});
	expect(f.session.execute).toHaveBeenCalledTimes(1);
});

it("updates the visible size locally and ignores unchanged sizes, cancelled custom input and obsolete revisions", async () => {
	const f = await setup();
	expect(f.registry.getToolbar().find((t) => t.id === "format")).toMatchObject({
		value: "12",
		label: "Font size: 12 pt",
	});
	await applyFormat(f, { size: "12" });
	expect(f.session.execute).not.toHaveBeenCalled();
	await act(async () => {
		f.session.state = { ...f.session.state, fontSize: null };
		f.session.publish();
	});
	expect(f.registry.getToolbar().find((t) => t.id === "format")?.value).toBe(
		"—",
	);
	await applyFormat(f, { size: "custom" });
	expect(f.host.dialogs.prompt).toHaveBeenCalledWith(
		"Font size (1–200 pt)",
		"12",
		"number",
	);
	expect(f.session.execute).not.toHaveBeenCalled();
	vi.mocked(f.host.dialogs.prompt).mockResolvedValueOnce("13.5");
	await applyFormat(f, { size: "custom" });
	expect(f.session.execute).toHaveBeenCalledWith("format", { size: 13.5 });
	const pending = await openFormat(f);
	f.session.state.revision++;
	await act(async () => {
		f.choose("custom");
		await pending.done();
	});
	expect(f.host.dialogs.prompt).toHaveBeenCalledTimes(2);
	expect(f.session.execute).toHaveBeenCalledOnce();
});

it.each(["0", "201", "NaN", ""])(
	"rejects invalid custom size %s without changing the selection",
	async (value) => {
		const f = await setup();
		vi.mocked(f.host.dialogs.prompt).mockResolvedValueOnce(value);
		const pending = await openFormat(f);
		f.choose("custom");
		await expect(pending.done()).rejects.toThrow("between 1 and 200");
		expect(f.session.execute).not.toHaveBeenCalled();
	},
);
