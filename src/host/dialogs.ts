import type { Acode, DocumentDialogs } from "./types";

export function createDialogs(
	acode: Acode,
	baseUrl: string,
	active: () => boolean,
	activityVersion: () => number = () => 0,
) {
	const pending = new Set<() => void>();
	const listeners = new Set<() => void>();
	let depth = 0;
	const changeDepth = (delta: number) => {
		const wasBusy = depth > 0;
		depth += delta;
		if (wasBusy !== depth > 0) for (const listener of listeners) listener();
	};
	let disposed = false;
	let cancelMenu = () => {};
	// Some Acode prompt versions dismiss on Back without settling their promise.
	// Observe only the native dialog created by this call; never alter its DOM or Back stack.
	function request<T>(show: () => Promise<T>): Promise<T | null> {
		if (disposed || !active()) return Promise.resolve(null);
		const version = activityVersion();
		changeDepth(1);
		const existing = new Set(document.querySelectorAll(".prompt"));
		return new Promise((resolve, reject) => {
			let settled = false;
			let element: Element | undefined;
			const finish = (value: T | null, error?: unknown) => {
				if (settled) return;
				settled = true;
				observer.disconnect();
				pending.delete(cancel);
				changeDepth(-1);
				if (
					error != null &&
					!(error instanceof Error && /cancelled|canceled/i.test(error.message))
				)
					reject(error);
				else
					resolve(
						!disposed && active() && version === activityVersion()
							? value
							: null,
					);
			};
			const cancel = () => finish(null);
			const observer = new MutationObserver(() => {
				element ||= [...document.querySelectorAll(".prompt")].find(
					(node) => !existing.has(node),
				);
				if (element && !element.isConnected) cancel();
			});
			pending.add(cancel);
			observer.observe(document.body, { childList: true, subtree: true });
			try {
				Promise.resolve(show()).then(
					(value) => finish(value),
					(error) => finish(null, error),
				);
			} catch (error) {
				finish(null, error);
			}
		});
	}
	const dialogs: DocumentDialogs = {
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		menu: (items, x, y) => {
			cancelMenu();
			if (disposed || !active()) return Promise.resolve(null);
			changeDepth(1);
			return new Promise((resolve, reject) => {
				let finished = false;
				let menu: (HTMLElement & { show(): void; hide(): void }) | undefined;
				const finish = (value: string | null, error?: unknown) => {
					if (finished) return;
					finished = true;
					pending.delete(cancel);
					changeDepth(-1);
					if (error) reject(error);
					else resolve(!disposed && active() ? value : null);
				};
				const cancel = () => {
					if (!finished && menu?.isConnected) menu.hide();
					finish(null);
				};
				try {
					menu = acode.require("contextMenu")({
						items: items
							.filter((item) => !item.disabled)
							.map((item) => [item.text, item.value]),
						left: `${Math.max(8, x)}px`,
						top: `${Math.max(8, y)}px`,
						onselect: (value) => finish(value),
						// Acode hides before calling onselect; let that callback resolve first.
						onhide: () => {
							queueMicrotask(() => finish(null));
						},
					});
					cancelMenu = cancel;
					pending.add(cancel);
					menu.show();
					const viewport = window.visualViewport;
					const left = viewport?.offsetLeft || 0,
						top = viewport?.offsetTop || 0;
					menu.style.left = `${Math.max(left + 8, Math.min(x, left + (viewport?.width || innerWidth) - menu.offsetWidth - 8))}px`;
					menu.style.top = `${Math.max(top + 8, Math.min(y, top + (viewport?.height || innerHeight) - menu.offsetHeight - 8))}px`;
				} catch (error) {
					finish(null, error);
				}
			});
		},
		get busy() {
			return depth > 0;
		},
		prompt: async (title, value = "", type = "text", options) => {
			const result = await request(() =>
				acode.require("prompt")(title, value, type, options),
			);
			return result == null ? null : String(result);
		},
		select: (title, items, selected) =>
			request(
				() =>
					new Promise<string | null>((resolve, reject) => {
						acode
							.require("select")(
								title,
								items.map((item) => ({ ...item, text: escapeHtml(item.text) })),
								{
									default: selected,
									onCancel: () => resolve(null),
								},
							)
							.then(resolve, reject);
					}),
			),
		fields: async (title, fields, options) => {
			const changed = new Set<string>();
			const inputs = fields.map((field) => {
				const input = {
					...field,
					placeholder: field.name,
					onchange: () => {
						changed.add(field.id);
					},
				};
				// Acode uses placeholder as checkbox text; other inputs need a
				// group heading so their label remains visible after entering a value.
				return ["checkbox", "radio"].includes(field.type || "")
					? input
					: [field.name, input];
			});
			const values = await request(() =>
				acode.require("multiPrompt")(title, inputs),
			);
			if (!values || !options?.changedOnly) return values;
			return Object.fromEntries(
				fields
					.filter(
						(field) =>
							changed.has(field.id) ||
							String(values[field.id] ?? "") !== String(field.value ?? ""),
					)
					.map((field) => [field.id, values[field.id]]),
			);
		},
		color: async (value) => {
			const result = await request(() => acode.require("colorPicker")(value));
			if (!result) return null;
			const canvas = document.createElement("canvas");
			canvas.width = canvas.height = 1;
			const context = canvas.getContext("2d");
			if (!context)
				throw Error("Color selection is unavailable on this device.");
			context.fillStyle = result;
			context.fillRect(0, 0, 1, 1);
			const rgb = context.getImageData(0, 0, 1, 1).data;
			return ("#" +
				Array.from(rgb)
					.slice(0, 3)
					.map((value) => value.toString(16).padStart(2, "0"))
					.join("")) as `#${string}`;
		},
		colorWithReset: async (value, options) => {
			if (!options) return dialogs.color(value);
			const choice = await dialogs.select(
				options.label,
				[
					{ value: "choose", text: "Choose color…" },
					{ value: "clear", text: options.clearLabel },
				],
				options.cleared ? "clear" : "choose",
			);
			if (choice === "clear") return undefined;
			return choice === "choose" ? dialogs.color(value) : null;
		},
		error: async (error) => {
			if (
				error == null ||
				disposed ||
				(error instanceof Error && error.name === "AbortError")
			)
				return;
			await request(() =>
				acode.require("alert")(
					"Docs",
					error instanceof Error ? error.message : String(error),
				),
			);
		},
		pickFile: async (title) => {
			const result = await request(() =>
				acode.require("fileBrowser")("file", title),
			);
			return result
				? {
						uri: result.url,
						name:
							result.name ||
							decodeURIComponent(result.url.split("/").pop() || "document"),
					}
				: null;
		},
		folder: async (title) =>
			(await request(() => acode.require("fileBrowser")("folder", title)))
				?.url || null,
		box: (title, mount, close, submit) => {
			if (disposed || !active()) return () => {};
			changeDepth(1);
			let finished = false;
			let content: HTMLElement | undefined;
			let observer: MutationObserver | undefined;
			const finish = () => {
				if (finished) return;
				finished = true;
				changeDepth(-1);
				observer?.disconnect();
				pending.delete(dismiss);
				close();
			};
			const dismiss = () => {
				if (finished) return;
				// Back already started native dismissal; calling hide twice would remove its mask twice.
				if (content?.isConnected && !content.closest(".hide")) box.hide();
				finish();
			};
			const box = acode.require("dialogBox")(
				title,
				'<div class="docs-native-content"></div>',
				submit ? "Apply" : "Done",
				submit ? "Cancel" : undefined,
			);
			pending.add(dismiss);
			box
				.onhide(finish)
				.cancel(dismiss)
				.ok(() => {
					if (!submit || submit() !== false) dismiss();
				})
				.then((children) => {
					content = children[0] as HTMLElement;
					if (finished) {
						box.hide();
						return;
					}
					content.style.cssText =
						"display:block;min-width:0;width:100%;height:auto;";
					const root = content.attachShadow({ mode: "open" });
					const link = document.createElement("link");
					link.rel = "stylesheet";
					link.href = baseUrl + "styles.css";
					root.append(link);
					observer = new MutationObserver(() => {
						if (!content?.isConnected) finish();
					});
					observer.observe(document.body, { childList: true, subtree: true });
					mount(root);
				});
			return dismiss;
		},
	};
	return {
		dialogs,
		cancelMenu: () => cancelMenu(),
		dispose: () => {
			disposed = true;
			for (const cancel of [...pending]) cancel();
			listeners.clear();
		},
	};
}
function escapeHtml(value: string) {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}
