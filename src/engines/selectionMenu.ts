import type {
	EditorSession,
	SelectionMenuRequest,
	ClipboardAction,
} from "./types";
import type { WorkspaceHost } from "../host/types";

/** Keep native clipboard access outside the engine iframe and guard delayed Cut/Paste. */
export function connectSelectionMenu(
	session: EditorSession,
	host: WorkspaceHost,
	frame: HTMLIFrameElement,
) {
	let closed = false,
		requestId = 0;
	const usable = (request: SelectionMenuRequest) =>
		!closed &&
		host.isActive() &&
		!session.getState().busy &&
		request.selection.revision === session.getState().revision;
	const unsubscribe = session.subscribeSelectionMenu?.(async (request) => {
		if (!usable(request) || host.dialogs.busy || !session.clipboard) return;
		const id = ++requestId;
		const current = () => id === requestId && usable(request);
		try {
			const rect = frame.getBoundingClientRect();
			const writable = !session.getState().readOnly;
			const action = await host.dialogs.menu(
				[
					{ text: "Cut", value: "cut", disabled: !writable || !host.clipboard },
					{ text: "Copy", value: "copy", disabled: !host.clipboard },
					{
						text: "Paste",
						value: "paste",
						disabled: !writable || !host.clipboard,
					},
					{ text: "Select all", value: "selectall" },
				],
				rect.left + request.x,
				rect.top + request.y,
			);
			if (!action || !current()) return;
			if (action === "copy" || action === "cut") {
				const text = await session.clipboard("copy", request.selection);
				if (typeof text !== "string" || !current()) return;
				await host.clipboard!.writeText(text);
				if (action === "copy" || !current()) return;
			}
			const text =
				action === "paste" ? await host.clipboard!.readText() : undefined;
			if (current())
				await session.clipboard(
					action as ClipboardAction,
					request.selection,
					text,
				);
		} catch (error) {
			if (current()) void host.dialogs.error(error);
		}
	});
	return () => {
		closed = true;
		requestId++;
		unsubscribe?.();
	};
}
