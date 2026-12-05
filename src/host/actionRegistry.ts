import type { ActionId } from "./actions";
import type {
	ActionRegistration,
	DocumentActions,
	ToolbarActions,
	ToolbarEntry,
} from "./types";

/** Local to one tab: presentation updates never call the host command API. */
export function createActionRegistry() {
	const actions: DocumentActions = {};
	const metadata: ToolbarActions = {};
	const listeners = new Set<() => void>();
	let snapshot: readonly ToolbarEntry[] = [];
	function publish() {
		const next = (Object.keys(metadata) as ActionId[])
			.map((id) => ({ ...metadata[id]!, id }))
			.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
		if (
			next.length === snapshot.length &&
			next.every((item, i) => {
				const old = snapshot[i];
				return (
					item.id === old.id &&
					item.label === old.label &&
					item.icon === old.icon &&
					item.value === old.value &&
					item.order === old.order &&
					item.group === old.group &&
					item.expanded === old.expanded &&
					item.tone === old.tone &&
					item.placement === old.placement &&
					!!item.disabled === !!old.disabled &&
					item.pressed === old.pressed
				);
			})
		)
			return;
		snapshot = next;
		listeners.forEach((listener) => listener());
	}
	return {
		actions,
		getToolbar: () => snapshot,
		subscribeActions: (listener: () => void) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		registerActions(
			registered: DocumentActions,
			toolbar: ToolbarActions = {},
		): ActionRegistration {
			const owned: DocumentActions = {};
			let current = toolbar;
			let disposed = false;
			for (const id of Object.keys(registered) as ActionId[]) {
				const run = registered[id];
				if (!run) continue;
				owned[id] = actions[id] = () => {
					if (!disposed && actions[id] === owned[id] && !current[id]?.disabled)
						return run();
				};
			}
			const updateToolbar = (next: ToolbarActions) => {
				if (disposed) return;
				current = next;
				for (const id of Object.keys(owned) as ActionId[]) {
					if (actions[id] !== owned[id]) continue;
					if (next[id]) metadata[id] = next[id];
					else delete metadata[id];
				}
				publish();
			};
			updateToolbar(toolbar);
			return {
				updateToolbar,
				dispose() {
					disposed = true;
					for (const id of Object.keys(owned) as ActionId[]) {
						if (actions[id] !== owned[id]) continue;
						delete actions[id];
						delete metadata[id];
					}
					publish();
				},
			};
		},
		clear() {
			for (const id of Object.keys(actions) as ActionId[]) delete actions[id];
			for (const id of Object.keys(metadata) as ActionId[]) delete metadata[id];
			publish();
			listeners.clear();
		},
	};
}
