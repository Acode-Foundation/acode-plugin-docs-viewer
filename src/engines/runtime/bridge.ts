import type { EditorSession } from "../types";
import { shortcutAction } from "../../host/shortcut";

export function serve(
	factory: (
		input: {
			bytes: ArrayBuffer;
			recovery?: import("../../recovery/store").RecoveryPayload;
			name: string;
			readOnly: boolean;
			haptic?: () => void;
		},
		reportError: (error: unknown) => void,
	) => Promise<EditorSession>,
) {
	let initialized = false;
	addEventListener("message", async (event) => {
		if (
			initialized ||
			event.source !== parent ||
			event.origin !== location.origin ||
			event.data?.type !== "acode-docs-init" ||
			event.ports.length !== 1
		)
			return;
		initialized = true;
		const port = event.ports[0];
		let session: EditorSession | undefined;
		let unsubscribe: (() => void) | undefined;
		let unsubscribeMenu: (() => void) | undefined;
		let closed = false;
		const dispose = () => {
			if (closed) return;
			closed = true;
			removeEventListener("keydown", shortcut, true);
			removeEventListener("pagehide", dispose);
			unsubscribe?.();
			unsubscribeMenu?.();
			session?.dispose();
			port.close();
		};
		const shortcut = (event: KeyboardEvent) => {
			const action = shortcutAction(event);
			if (!action) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			port.postMessage({ type: "action", action });
		};
		addEventListener("pagehide", dispose, { once: true });
		port.onmessage = ({ data }) => {
			if (data.method === "dispose") dispose();
		};
		try {
			for (const name of [
				"primary",
				"secondary",
				"primary-text",
				"secondary-text",
				"accent",
				"card-border",
			]) {
				const color = event.data.input?.theme?.[name];
				if (typeof color === "string" && CSS.supports("color", color))
					document.documentElement.style.setProperty("--" + name, color);
			}
			session = await factory(
				{
					...event.data.input,
					haptic: () => {
						if (!closed) port.postMessage({ type: "action", action: "haptic" });
					},
				},
				(error) => {
					if (!closed)
						port.postMessage({
							type: "error",
							error: String((error as Error)?.message || error),
						});
				},
			);
			if (closed) {
				session.dispose();
				return;
			}
			await session.ready;
			if (closed) return;
			const active = session;
			addEventListener("keydown", shortcut, true);
			const publish = () =>
				!closed &&
				port.postMessage({ type: "state", state: active.getState() });
			unsubscribe = active.subscribe(publish);
			unsubscribeMenu = active.subscribeSelectionMenu?.((request) => {
				if (!closed) port.postMessage({ type: "selection-menu", request });
			});
			publish();
			port.postMessage({ id: event.data.id });
			port.onmessage = async ({ data }) => {
				if (closed) return;
				try {
					if (data.method === "dispose") {
						dispose();
						return;
					}
					let value: unknown;
					switch (data.method) {
						case "captureRecovery":
							value = await active.captureRecovery?.();
							break;
						case "captureSelection":
							value = await active.captureSelection();
							break;
						case "restoreSelection":
							value = await active.restoreSelection(data.args[0]);
							break;
						case "execute":
							value = await active.execute(data.args[0], data.args[1]);
							break;
						case "input":
							if (
								data.args[0]?.type === "key" &&
								(data.args[0].ctrlKey || data.args[0].metaKey)
							) {
								const action = shortcutAction(
									new KeyboardEvent("keydown", data.args[0]),
								);
								if (action) {
									port.postMessage({ type: "action", action });
									break;
								}
							}
							value = await active.input?.(data.args[0]);
							break;
						case "focus":
							value = await active.focus?.();
							break;
						case "clipboard":
							value = await active.clipboard?.(
								data.args[0],
								data.args[1],
								data.args[2],
							);
							break;
						case "serialize":
							value = await active.serialize(data.args[0], data.args[1]);
							break;
						case "commit":
							value = await active.commit?.();
							break;
						case "acknowledgeSave":
							value = await active.acknowledgeSave?.(data.args[0]);
							break;
						case "setKeyboardVisible":
							value = await active.setKeyboardVisible?.(data.args[0]);
							break;
						default:
							throw Error("Unknown document operation.");
					}
					if (!closed) port.postMessage({ id: data.id, value });
				} catch (error) {
					if (!closed)
						port.postMessage({
							id: data.id,
							error: String((error as Error).message || error),
						});
				}
			};
		} catch (error) {
			if (!closed)
				port.postMessage({
					id: event.data.id,
					error: String((error as Error).message || error),
				});
			dispose();
		}
	});
}
