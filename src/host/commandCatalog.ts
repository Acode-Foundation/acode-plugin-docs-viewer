import { actionLabels, internalActions, type ActionId } from "./actions";
import type { Acode } from "./types";

/** Acode rebuilds its keymap on every add/remove. Only do this at lifecycle boundaries. */
export function registerCommandCatalog(
	acode: Acode,
	execute: (id: ActionId) => Promise<void>,
	onError: (error: unknown) => void,
) {
	const pending = (Object.keys(actionLabels) as ActionId[]).filter(
		(id) => !internalActions.has(id),
	);
	const registered: ActionId[] = [];
	let timer: ReturnType<typeof setTimeout>;
	let disposed = false;
	let finish!: () => void;
	const ready = new Promise<void>((resolve) => {
		finish = resolve;
	});
	function next() {
		if (disposed) return;
		const id = pending.shift();
		if (!id) {
			finish();
			return;
		}
		try {
			acode.addCommand?.({
				name: "docs-" + id,
				description: "Docs: " + actionLabels[id],
				requiresView: false,
				readOnly: true,
				exec: () => {
					if (!disposed) void execute(id);
				},
			});
			registered.push(id);
			// Give WebView a frame between expensive host keymap rebuilds.
			timer = setTimeout(next, 16);
		} catch (error) {
			finish();
			onError(error);
		}
	}
	timer = setTimeout(next, 0);
	return {
		ready,
		dispose() {
			disposed = true;
			clearTimeout(timer);
			finish();
			for (const id of registered.splice(0))
				acode.removeCommand?.("docs-" + id);
		},
	};
}
