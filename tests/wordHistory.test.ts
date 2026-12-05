// @vitest-environment jsdom
import { openWord } from "../src/engines/runtime/word";

// These engine doubles model commands/surfaces, not ProseMirror documents.
// Persistent content comparison is covered with real nodes in contentState.test.ts.
vi.mock("../src/engines/runtime/wordContent", () => ({
	wordContent: (editor: any) => editor.state.doc,
	sameWordContent: (a: unknown, b: unknown) => a === b,
}));

it("reads and executes document-wide history without invoking editing commands to query availability", async () => {
	let config: any;
	let history = { canUndo: false, canRedo: false, undoDepth: 0, redoDepth: 0 };
	const listeners = new Map<string, () => void>();
	const presentation = {
		on: (name: string, callback: () => void) => listeners.set(name, callback),
		off: vi.fn(),
		getHistoryState: () => history,
		undo: vi.fn(() => {
			history = { canUndo: false, canRedo: true, undoDepth: 0, redoDepth: 1 };
			listeners.get("historyStateChange")?.();
		}),
		redo: vi.fn(),
	};
	const active = {
		presentationEditor: presentation,
		state: {
			doc: { nodesBetween: () => {} },
			selection: { toJSON: () => ({ type: "text" }) },
		},
		getAttributes: () => ({}),
		isActive: () => false,
		can: vi.fn(() => {
			throw Error("Availability must not run commands");
		}),
		off: vi.fn(),
	};
	window.SuperDoc = class {
		activeEditor = active;
		constructor(value: unknown) {
			config = value;
		}
		setZoomMode() {}
		destroy() {}
	} as any;
	const session = await openWord({
		bytes: new ArrayBuffer(0),
		name: "test.docx",
		readOnly: false,
	});
	const notify = vi.fn();
	session.subscribe(notify);
	config.onReady();
	await session.ready;
	expect(session.getState().capabilities.undo?.enabled).toBe(false);
	history = { canUndo: true, canRedo: false, undoDepth: 1, redoDepth: 0 };
	config.onEditorUpdate();
	expect(session.getState().capabilities.undo?.enabled).toBe(true);
	await session.execute("undo");
	expect(presentation.undo).toHaveBeenCalledOnce();
	expect(session.getState().capabilities.redo?.enabled).toBe(true);
	await session.execute("redo");
	expect(presentation.redo).toHaveBeenCalledOnce();
	expect(active.can).not.toHaveBeenCalled();
	expect(notify).toHaveBeenCalledTimes(3);
	session.dispose();
	expect(presentation.off).toHaveBeenCalledWith(
		"historyStateChange",
		expect.any(Function),
	);
});

it("applies only requested formatting through one transaction and guards object deletion by selection and revision", async () => {
	let config: any;
	let selected = { type: "text", anchor: 0 };
	const chain = {
		setBold: vi.fn(),
		unsetBold: vi.fn(),
		setItalic: vi.fn(),
		unsetItalic: vi.fn(),
		setFontSize: vi.fn(),
		run: vi.fn(),
	};
	const active = {
		state: {
			selection: { from: 0, toJSON: () => selected },
			doc: {
				nodeAt: () => ({ type: { name: "image" } }),
				nodesBetween: () => {},
			},
		},
		getAttributes: () => ({}),
		isActive: () => false,
		off: vi.fn(),
		commands: { deleteSelection: vi.fn() },
		chain: vi.fn(() => chain),
	};
	window.SuperDoc = class {
		activeEditor = active;
		constructor(value: any) {
			config = value;
		}
		setZoomMode() {}
		destroy() {}
	} as any;
	const session = await openWord({
		bytes: new ArrayBuffer(0),
		name: "test.docx",
		readOnly: false,
	});
	config.onReady();
	await session.ready;
	await session.execute("format", { bold: true, size: 18 });
	expect(chain.setBold).toHaveBeenCalledOnce();
	expect(chain.setItalic).not.toHaveBeenCalled();
	expect(chain.unsetItalic).not.toHaveBeenCalled();
	expect(chain.setFontSize).toHaveBeenCalledWith("18pt");
	expect(chain.run).toHaveBeenCalledOnce();
	await session.execute("format", {});
	expect(chain.run).toHaveBeenCalledOnce();
	selected = { type: "node", anchor: 0 };
	const selection = await session.captureSelection();
	selected = { type: "node", anchor: 5 };
	await expect(session.execute("delete-object", selection)).rejects.toThrow(
		"selected object changed",
	);
	expect(active.commands.deleteSelection).not.toHaveBeenCalled();
	selected = { type: "node", anchor: 0 };
	config.onEditorUpdate();
	await expect(session.execute("delete-object", selection)).rejects.toThrow(
		"selected object changed",
	);
	await session.execute("delete-object", await session.captureSelection());
	expect(active.commands.deleteSelection).toHaveBeenCalledOnce();
	session.dispose();
});

it("routes header formatting and clipboard through its surface and rejects body selections after switching", async () => {
	let config: any;
	const events = new Map<string, () => void>();
	function makeEditor(text: string) {
		return {
			state: {
				selection: {
					empty: false,
					from: 1,
					to: 4,
					toJSON: () => ({ type: "text", anchor: 1, head: 4 }),
				},
				doc: { textBetween: () => text, nodesBetween: () => {} },
			},
			getAttributes: () => ({ fontSize: "12pt" }),
			isActive: () => false,
			on: vi.fn(),
			off: vi.fn(),
			commands: { setColor: vi.fn() },
		};
	}
	const body = makeEditor("body"),
		header = makeEditor("header");
	let active = body;
	const presentation = {
		getActiveEditor: () => active,
		on: (name: string, fn: () => void) => events.set(name, fn),
		off: vi.fn(),
		getHistoryState: () => ({ canUndo: true }),
		undo: vi.fn(),
	};
	Object.assign(body, { presentationEditor: presentation });
	window.SuperDoc = class {
		activeEditor = body;
		constructor(value: unknown) {
			config = value;
		}
		setZoomMode() {}
		destroy() {}
	} as any;
	const session = await openWord({
		bytes: new ArrayBuffer(0),
		name: "header.docx",
		readOnly: false,
	});
	config.onReady();
	const original = await session.captureSelection();
	active = header;
	events.get("activeSurfaceChange")?.();
	expect(session.getState().revision).toBe(0);
	await expect(session.restoreSelection(original)).rejects.toThrow("selection");
	await session.execute("text-color", "#ff0000");
	expect(header.commands.setColor).toHaveBeenCalledWith("#ff0000");
	expect(body.commands.setColor).not.toHaveBeenCalled();
	expect(
		await session.clipboard?.("copy", await session.captureSelection()),
	).toBe("header");
	await session.execute("undo");
	expect(presentation.undo).toHaveBeenCalledOnce();
	active = body;
	events.get("activeSurfaceChange")?.();
	await expect(session.restoreSelection(original)).rejects.toThrow("selection");
	session.dispose();
	expect(body.off).toHaveBeenCalledWith(
		"selectionUpdate",
		expect.any(Function),
	);
	expect(header.off).toHaveBeenCalledWith(
		"selectionUpdate",
		expect.any(Function),
	);
});
