import { connectQuickTools } from "../src/engines/quickTools";
import type {
	EditorSession,
	EditorState,
	QuickToolsAdapter,
} from "../src/engines/types";
import type { WorkspaceHost } from "../src/host/types";

it("routes document actions and input through the current session, preserves selection and reports actual availability", async () => {
	let state: EditorState = {
		revision: 1,
		readOnly: false,
		busy: false,
		capabilities: {
			undo: { enabled: false },
			redo: { enabled: true },
			find: { enabled: true },
		},
	};
	const session = {
		getState: () => state,
		subscribe: () => () => {},
		input: vi.fn(),
		focus: vi.fn(),
		captureSelection: vi.fn(),
		restoreSelection: vi.fn(),
	} as unknown as EditorSession;
	let adapter!: QuickToolsAdapter,
		active = true;
	const unregister = vi.fn(),
		action = vi.fn();
	const host = {
		registerQuickTools: (value: QuickToolsAdapter) => {
			adapter = value;
			return unregister;
		},
		isActive: () => active,
		executeAction: action,
		dialogs: { busy: false, error: vi.fn() },
	} as unknown as WorkspaceHost;
	const close = connectQuickTools(session, host),
		context = { signal: new AbortController().signal };
	expect(adapter.getState()).toEqual({ enabled: true, busy: false });
	expect(adapter.canHandle({ type: "command", command: "undo" })).toBe(false);
	expect(adapter.canHandle({ type: "command", command: "redo" })).toBe(true);
	expect(adapter.canHandle({ type: "command", command: "movelinesup" })).toBe(
		false,
	);
	await adapter.execute({ type: "command", command: "saveFile" }, context);
	expect(action).toHaveBeenCalledWith("save");
	await adapter.execute({ type: "text", text: "hello" }, context);
	expect(session.input).toHaveBeenCalledWith({ type: "text", text: "hello" });
	await adapter.restoreSelection({ revision: 0, value: {} });
	expect(session.restoreSelection).not.toHaveBeenCalled();
	await adapter.restoreSelection({ revision: 1, value: { from: 2, to: 4 } });
	expect(session.restoreSelection).toHaveBeenCalledOnce();
	state = { ...state, busy: true };
	expect(adapter.getState().enabled).toBe(true);
	await adapter.execute({ type: "text", text: "blocked" }, context);
	state = { ...state, busy: false };
	active = false;
	await adapter.execute({ type: "text", text: "stale" }, context);
	expect(session.input).toHaveBeenCalledTimes(1);
	close();
	expect(unregister).toHaveBeenCalledOnce();
	expect(adapter.getState().enabled).toBe(false);
});

it("keeps old hosts usable without registering quicktools or focusing the engine", () => {
	const focus = vi.fn();
	const close = connectQuickTools(
		{ focus } as unknown as EditorSession,
		{} as WorkspaceHost,
	);
	expect(focus).not.toHaveBeenCalled();
	close();
});

it("publishes native-dialog busy transitions and routes only available paragraph commands", async () => {
	let adapter!: QuickToolsAdapter,
		notify!: () => void,
		busy = false;
	const input = vi.fn(),
		removeDialog = vi.fn(),
		removeSession = vi.fn();
	const host = {
		isActive: () => true,
		registerQuickTools: (a: QuickToolsAdapter) => {
			adapter = a;
			return () => {};
		},
		dialogs: {
			get busy() {
				return busy;
			},
			subscribe: (fn: () => void) => {
				notify = fn;
				return removeDialog;
			},
		},
	} as unknown as WorkspaceHost;
	const session = {
		getState: () => ({
			readOnly: false,
			busy: false,
			inputCommands: { copylinesdown: true, movelinesup: false },
		}),
		subscribe: () => removeSession,
		input,
	} as unknown as EditorSession;
	const close = connectQuickTools(session, host),
		changed = vi.fn();
	const unsubscribe = adapter.subscribe(changed);
	expect(adapter.canHandle({ type: "command", command: "copylinesdown" })).toBe(
		true,
	);
	expect(adapter.canHandle({ type: "command", command: "movelinesup" })).toBe(
		false,
	);
	await adapter.execute(
		{ type: "command", command: "copylinesdown" },
		{ signal: new AbortController().signal },
	);
	expect(input).toHaveBeenCalledWith({
		type: "command",
		command: "copylinesdown",
	});
	busy = true;
	notify();
	expect(changed).toHaveBeenCalledOnce();
	expect(adapter.getState().busy).toBe(true);
	await adapter.execute(
		{ type: "command", command: "copylinesdown" },
		{ signal: new AbortController().signal },
	);
	expect(input).toHaveBeenCalledOnce();
	unsubscribe();
	close();
	expect(removeDialog).toHaveBeenCalledOnce();
	expect(removeSession).toHaveBeenCalledOnce();
});
