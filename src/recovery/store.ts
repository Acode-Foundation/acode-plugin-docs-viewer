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
	/** Missing when an older build's stored Blob became unreadable. */
	source?: Blob;
	baseline?: Blob;
	payload?: RecoveryPayload;
}
interface RecoveryDB extends DBSchema {
	documents: { key: string; value: RecoveryRecord };
	meta: { key: string; value: string };
}
const BYTES = "__docsRecoveryBytes";
type StoredBytes = {
	[BYTES]: true;
	bytes: ArrayBuffer;
	type: string;
	name?: string;
	lastModified?: number;
};
/** Only arrays and plain objects are walked; anything else is stored as is. */
const container = (
	value: unknown,
): value is Record<string, unknown> | unknown[] => {
	if (Array.isArray(value)) return true;
	if (!value || typeof value !== "object") return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
};
async function walk(
	value: Record<string, unknown> | unknown[],
	visit: (child: unknown) => Promise<unknown>,
) {
	if (Array.isArray(value)) return Promise.all(Array.from(value, visit));
	const entries = await Promise.all(
		Object.entries(value).map(async ([key, child]) => [key, await visit(child)]),
	);
	return Object.fromEntries(entries);
}

/** iOS WebKit loses the files behind Blobs stored in IndexedDB once the app
 * restarts; reads then fail with NotFoundError. Store plain bytes instead.
 * A Blob referenced twice is read once and stored once. */
function pack(
	value: unknown,
	seen = new Map<Blob, Promise<StoredBytes>>(),
): Promise<unknown> {
	if (value instanceof Blob) {
		let stored = seen.get(value);
		if (!stored) {
			const file = value as Partial<File>;
			stored = value.arrayBuffer().then((bytes) => {
				const result: StoredBytes = { [BYTES]: true, bytes, type: value.type };
				if (typeof file.name === "string") {
					result.name = file.name;
					result.lastModified = file.lastModified;
				}
				return result;
			});
			seen.set(value, stored);
		}
		return stored;
	}
	if (!container(value)) return Promise.resolve(value);
	return walk(value, (child) => pack(child, seen));
}
/** Rebuild Blobs. A Blob stored by an older build is read now, so a lost one
 * fails here (returning undefined) instead of in the opened tab. */
async function unpack(value: unknown): Promise<unknown> {
	if (value instanceof Blob)
		return value.arrayBuffer().then(
			(bytes) => new Blob([bytes], { type: value.type }),
			() => undefined,
		);
	if (!container(value)) return value;
	if (!Array.isArray(value) && value[BYTES]) {
		const stored = value as unknown as StoredBytes;
		const blob = new Blob([stored.bytes], { type: stored.type });
		return stored.name === undefined
			? blob
			: Object.assign(blob, {
					name: stored.name,
					lastModified: stored.lastModified ?? Date.now(),
					webkitRelativePath: "",
				});
	}
	return walk(value, unpack);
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
	// pack() awaits before its transaction exists, so operations are chained to
	// commit in call order (a close's remove must not precede an earlier put).
	let pending: Promise<unknown> = Promise.resolve();
	function serial<T>(job: () => Promise<T>) {
		const run = pending.then(job, job);
		pending = run.catch(() => {});
		return run;
	}
	function transaction() {
		return db.transaction(["documents", "meta"], "readwrite");
	}
	return {
		/** Records whose source bytes were lost come back without a source. */
		list: async () =>
			Promise.all(
				(await db.getAll("documents")).map(
					(record) => unpack(record) as Promise<RecoveryRecord>,
				),
			),
		active: () => db.get("meta", "active"),
		put: (record: RecoveryRecord) =>
			serial(async () => {
				// Read Blobs before the transaction: awaiting inside it would commit it early.
				const stored = (await pack(record)) as RecoveryRecord;
				await write(async (tx) => {
					await tx.objectStore("documents").put(stored);
				});
			}),
		remove: (id: string) =>
			serial(() =>
				write(async (tx) => {
					await tx.objectStore("documents").delete(id);
				}),
			),
		setActive: (id: string) =>
			serial(() =>
				write(async (tx) => {
					await tx.objectStore("meta").put(id, "active");
				}),
			),
		/** Closes once queued operations have run. */
		close: () => serial(async () => db.close()),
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
