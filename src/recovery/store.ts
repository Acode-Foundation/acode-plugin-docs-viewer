import { openDB, type DBSchema } from "idb";

export interface RecoveryPayload<T = unknown> {
	version: 1;
	kind: string;
	value: T;
	dirty?: boolean;
}
export interface RecoveryRecord {
	id: string;
	name: string;
	uri?: string;
	readOnly?: boolean;
	pinned?: boolean;
	order: number;
	dirty: boolean;
	source: Blob;
	baseline?: Blob;
	payload?: RecoveryPayload;
}
interface RecoveryDB extends DBSchema {
	documents: { key: string; value: RecoveryRecord };
	meta: { key: string; value: string };
}
export const recoveryId = () =>
	crypto.randomUUID?.() ||
	Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) =>
		value.toString(36),
	).join("-");

/** Each runtime owns a lease: late writes from an unloaded build cannot replace drafts. */
export async function openRecoveryStore(name = "app.acode.docs.recovery") {
	const db = await openDB<RecoveryDB>(name, 1, {
		upgrade(db) {
			db.createObjectStore("documents", { keyPath: "id" });
			db.createObjectStore("meta");
		},
		blocking() {
			db.close();
		},
	});
	const owner = recoveryId();
	await db.put("meta", owner, "owner");
	async function write(
		job: (tx: ReturnType<typeof transaction>) => void | Promise<void>,
	) {
		const tx = transaction();
		if ((await tx.objectStore("meta").get("owner")) !== owner) {
			tx.abort();
			await tx.done.catch(() => {});
			throw new DOMException(
				"A newer Docs session owns document recovery.",
				"AbortError",
			);
		}
		try {
			await job(tx);
			await tx.done;
		} catch (error) {
			try {
				tx.abort();
			} catch {
				/* Already completed or aborted. */
			}
			await tx.done.catch(() => {});
			throw error;
		}
	}
	function transaction() {
		return db.transaction(["documents", "meta"], "readwrite");
	}
	return {
		list: () => db.getAll("documents"),
		active: () => db.get("meta", "active"),
		put: (record: RecoveryRecord) =>
			write(async (tx) => {
				await tx.objectStore("documents").put(record);
			}),
		remove: (id: string) =>
			write(async (tx) => {
				await tx.objectStore("documents").delete(id);
			}),
		setActive: (id: string) =>
			write(async (tx) => {
				await tx.objectStore("meta").put(id, "active");
			}),
		close: () => db.close(),
	};
}

/** A single writer per document. Changes during capture run again; they are never acknowledged early. */
export function checkpointQueue(
	write: () => Promise<void>,
	onError: (error: unknown) => void,
) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let maximum: ReturnType<typeof setTimeout> | undefined;
	let pending: Promise<void> | undefined;
	let changed = false,
		closed = false;
	function clear() {
		clearTimeout(timer);
		clearTimeout(maximum);
		timer = maximum = undefined;
	}
	function flush(): Promise<void> {
		clear();
		if (pending)
			return pending.then(() => (changed && !closed ? flush() : undefined));
		if (closed || !changed) return Promise.resolve();
		changed = false;
		pending = write()
			.catch(onError)
			.finally(() => {
				pending = undefined;
			});
		return pending.then(() => (changed && !closed ? flush() : undefined));
	}
	return {
		change() {
			if (closed) return;
			changed = true;
			clearTimeout(timer);
			timer = setTimeout(() => void flush(), 500);
			maximum ??= setTimeout(() => void flush(), 2000);
		},
		flush,
		dispose() {
			closed = true;
			changed = false;
			clear();
		},
	};
}
