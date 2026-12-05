import type { ActionId } from "host/actions";
import type {
	EditorSelection,
	EditorSession,
	EditorState,
	SerializedDocument,
	EditorInput,
	SelectionMenuRequest,
	ClipboardAction,
} from "./types";

/** One private channel per iframe. The document never receives the Acode API. */
export class FrameSession implements EditorSession {
	private state: EditorState = {
		revision: 0,
		readOnly: true,
		busy: true,
		capabilities: {},
	};
	private listeners = new Set<() => void>();
	private menuListeners = new Set<(request: SelectionMenuRequest) => void>();
	private pending = new Map<
		number,
		{
			resolve: (value: any) => void;
			reject: (error: Error) => void;
			timer: ReturnType<typeof setTimeout>;
		}
	>();
	private sequence = 0;
	private closed = false;
	private port: MessagePort;
	readonly ready: Promise<void>;

	constructor(
		private frame: HTMLIFrameElement,
		url: string,
		input: {
			name: string;
			bytes: ArrayBuffer;
			recovery?: import("../recovery/store").RecoveryPayload;
			readOnly: boolean;
			theme?: Record<string, string>;
		},
		action: (id: ActionId) => void = () => {},
		onError: (error: Error) => void = console.error,
	) {
		const channel = new MessageChannel();
		this.port = channel.port1;
		this.port.onmessage = ({ data }) => {
			if (this.closed) return;
			if (data.type === "error") {
				onError(Error(data.error));
				return;
			}
			if (data.type === "selection-menu") {
				for (const listener of this.menuListeners) listener(data.request);
				return;
			}
			if (data.type === "action") {
				action(data.action);
				return;
			}
			if (data.type === "state") {
				this.state = data.state;
				for (const listener of this.listeners) listener();
				return;
			}
			const job = this.pending.get(data.id);
			if (!job) return;
			this.pending.delete(data.id);
			clearTimeout(job.timer);
			data.error ? job.reject(Error(data.error)) : job.resolve(data.value);
		};
		this.ready = new Promise<void>((resolve, reject) => {
			const id = ++this.sequence;
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(
					Error(
						"The document engine did not start. Check Android System WebView compatibility.",
					),
				);
			}, 30000);
			this.pending.set(id, { resolve, reject, timer });
			frame.onload = () => {
				frame.onload = null;
				if (!this.closed)
					frame.contentWindow?.postMessage(
						{ type: "acode-docs-init", id, input },
						targetOrigin(url),
						[channel.port2],
					);
			};
			frame.src = url;
		});
	}
	captureRecovery = () =>
		this.call("captureRecovery") as Promise<
			import("../recovery/store").RecoveryPayload
		>;
	getState = () => this.state;
	subscribe = (listener: () => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};
	private async call<T>(method: string, ...args: unknown[]): Promise<T> {
		await this.ready;
		if (this.closed) throw Error("This document is closed.");
		return new Promise((resolve, reject) => {
			const id = ++this.sequence;
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(Error("The document operation timed out."));
			}, 30000);
			this.pending.set(id, { resolve, reject, timer });
			this.port.postMessage({ id, method, args });
		});
	}
	captureSelection = () => this.call<EditorSelection>("captureSelection");
	restoreSelection = (selection: EditorSelection) =>
		this.call<void>("restoreSelection", selection);
	execute = (action: ActionId, value?: unknown) =>
		this.call<unknown>("execute", action, value);
	input = (input: EditorInput) => this.call<void>("input", input);
	focus = () => this.call<void>("focus");
	subscribeSelectionMenu = (
		listener: (request: SelectionMenuRequest) => void,
	) => {
		this.menuListeners.add(listener);
		return () => {
			this.menuListeners.delete(listener);
		};
	};
	clipboard = (
		action: ClipboardAction,
		selection: EditorSelection,
		text?: string,
	) => this.call<string | void>("clipboard", action, selection, text);
	serialize = (name: string, revision: number) =>
		this.call<SerializedDocument>("serialize", name, revision);
	commit = () => this.call<void>("commit");
	acknowledgeSave = (revision: number) =>
		this.call<void>("acknowledgeSave", revision);
	setKeyboardVisible = (visible: boolean) =>
		this.call<void>("setKeyboardVisible", visible);
	dispose() {
		if (this.closed) return;
		this.closed = true;
		this.port.postMessage({ method: "dispose" });
		this.port.close();
		this.frame.onload = null;
		for (const job of this.pending.values()) {
			clearTimeout(job.timer);
			job.reject(Error("This document is closed."));
		}
		this.pending.clear();
		this.listeners.clear();
		this.menuListeners.clear();
		this.frame.remove();
	}
}

/**
 * iOS serves plugin files from acode://localhost. URL parsing gives custom
 * schemes an opaque "null" origin, which postMessage rejects, so the engine
 * never starts. The frame was just navigated to our own engine page and the
 * engine still checks the sender, so any target is safe there.
 */
export function targetOrigin(url: string) {
	const origin = new URL(url).origin;
	return origin === "null" ? "*" : origin;
}
