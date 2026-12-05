import type { WorkspaceHost } from "../host/types";
import type {
	EditorSession,
	QuickToolsAdapter,
	ParagraphCommand,
} from "./types";

const commands = {
	undo: "undo",
	redo: "redo",
	saveFile: "save",
	find: "find",
} as const;
const keys = new Set([
	"ArrowLeft",
	"ArrowRight",
	"ArrowUp",
	"ArrowDown",
	"Home",
	"End",
	"PageUp",
	"PageDown",
	"Tab",
	"Delete",
	"Backspace",
	"Escape",
	"Enter",
]);

/** Engine input stays inside the private iframe channel; Acode owns the row. */
export function connectQuickTools(session: EditorSession, host: WorkspaceHost) {
	let closed = false;
	const usable = () =>
		!closed && host.isActive() && !session.getState().readOnly;
	const adapter: QuickToolsAdapter = {
		getState: () => ({
			enabled: !closed && !session.getState().readOnly,
			busy: session.getState().busy || host.dialogs.busy,
		}),
		subscribe(listener) {
			const removeSession = session.subscribe(listener);
			const removeDialogs = host.dialogs.subscribe?.(listener);
			return () => {
				removeSession();
				removeDialogs?.();
			};
		},
		canHandle(action) {
			if (session.getState().readOnly) return false;
			const input = session.getState().inputCapabilities;
			if (input) {
				if (action.type === "text") return input.text;
				if (action.type === "key")
					return (
						input.keys.includes(action.key) ||
						(input.text && Array.from(action.key).length === 1)
					);
				if (
					action.type === "command" &&
					["paste", "selectall"].includes(action.command)
				)
					return input.clipboard;
			}
			if (action.type === "modifier" || action.type === "text") return true;
			if (action.type === "key")
				return keys.has(action.key) || Array.from(action.key).length === 1;
			if (["paste", "selectall"].includes(action.command)) return true;
			if (action.command in (session.getState().inputCommands || {}))
				return !!session.getState().inputCommands?.[
					action.command as ParagraphCommand
				];
			const id = commands[action.command as keyof typeof commands];
			return (
				id === "save" || !!(id && session.getState().capabilities[id]?.enabled)
			);
		},
		captureSelection: () => session.captureSelection(),
		restoreSelection: async (selection) => {
			if (
				usable() &&
				selection &&
				selection.revision === session.getState().revision
			)
				await session.restoreSelection(selection);
		},
		async execute(action, { signal }) {
			if (
				!usable() ||
				signal.aborted ||
				session.getState().busy ||
				host.dialogs.busy
			)
				return;
			if (action.type === "text" || action.type === "key") {
				await session.input?.(action);
			} else if (action.type === "command") {
				if (
					session.getState().inputCommands?.[action.command as ParagraphCommand]
				)
					await session.input?.({
						type: "command",
						command: action.command as ParagraphCommand,
					});
				else if (action.command === "selectall")
					await session.input?.({ type: "key", key: "a", ctrlKey: true });
				else {
					const id = commands[action.command as keyof typeof commands];
					if (id) await host.executeAction(id);
				}
			}
		},
		focus: async () => {
			if (usable() && !host.dialogs.busy) await session.focus?.();
		},
		onError: (error) => {
			if (usable()) void host.dialogs.error(error);
		},
	};
	const unregister = host.registerQuickTools?.(adapter);
	return () => {
		closed = true;
		unregister?.();
	};
}
