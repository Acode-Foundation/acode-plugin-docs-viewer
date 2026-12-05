import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import {
	openRecoveryStore,
	checkpointQueue,
	type RecoveryRecord,
} from "../src/recovery/store";

beforeEach(() => {
	vi.stubGlobal("indexedDB", new IDBFactory());
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
const record = (): RecoveryRecord => ({
	id: "one",
	order: 0,
	name: "Untitled.pdf",
	dirty: true,
	source: new Blob(["source"]),
	payload: {
		version: 1,
		kind: "pdf",
		value: { text: "unsaved", image: new Blob(["image"]) },
	},
});

it("recovers binary sources and unsaved content after restart; a stale runtime cannot replace or delete them", async () => {
	const old = await openRecoveryStore();
	await old.put(record());
	await old.setActive("one");
	const current = await openRecoveryStore();
	const [saved] = await current.list();
	expect(await saved.source!.text()).toBe("source");
	expect((saved.payload?.value as any).text).toBe("unsaved");
	expect(await (saved.payload?.value as any).image.text()).toBe("image");
	expect(await current.active()).toBe("one");
	await expect(old.remove("one")).rejects.toThrow("newer Docs session");
	await expect(old.put({ ...record(), dirty: false })).rejects.toThrow(
		"newer Docs session",
	);
	expect((await current.list())[0].dirty).toBe(true);
	await current.remove("one");
	expect(await current.list()).toEqual([]);
	old.close();
	current.close();
});

it("an interrupted or uncloneable checkpoint retains the complete previous record", async () => {
	const store = await openRecoveryStore();
	await store.put(record());
	await expect(
		store.put({
			...record(),
			name: "bad",
			payload: { version: 1, kind: "pdf", value: () => {} },
		}),
	).rejects.toThrow();
	expect((await store.list())[0].name).toBe("Untitled.pdf");
	store.close();
});

it("coalesces checkpoints at 500ms, caps continuous changes at 2s, and flushes when requested", async () => {
	vi.useFakeTimers();
	const write = vi.fn(async () => {}),
		error = vi.fn();
	const queue = checkpointQueue(write, error);
	queue.change();
	await vi.advanceTimersByTimeAsync(499);
	expect(write).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1);
	expect(write).toHaveBeenCalledTimes(1);
	for (let i = 0; i < 5; i++) {
		queue.change();
		await vi.advanceTimersByTimeAsync(400);
	}
	expect(write).toHaveBeenCalledTimes(2);
	queue.change();
	await queue.flush();
	expect(write).toHaveBeenCalledTimes(3);
	queue.change();
	queue.dispose();
	await vi.runAllTimersAsync();
	expect(write).toHaveBeenCalledTimes(3);
	expect(error).not.toHaveBeenCalled();
});

it("serializes overlapping captures, checkpoints edits during writing and reports failures without dropping the old draft", async () => {
	let done!: () => void;
	const write = vi
		.fn()
		.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					done = resolve;
				}),
		)
		.mockResolvedValue(undefined);
	const error = vi.fn(),
		queue = checkpointQueue(write, error);
	queue.change();
	const first = queue.flush();
	queue.change();
	const second = queue.flush();
	expect(write).toHaveBeenCalledTimes(1);
	done();
	await Promise.all([first, second]);
	expect(write).toHaveBeenCalledTimes(2);
	write.mockRejectedValueOnce(Error("Quota exceeded"));
	queue.change();
	await queue.flush();
	expect(error).toHaveBeenCalledOnce();
	queue.dispose();
});

it("stores bytes rather than Blobs, which iOS cannot read after a restart", async () => {
	const store = await openRecoveryStore();
	await store.put(record());
	const raw = await new Promise<any>((resolve, reject) => {
		const open = indexedDB.open("app.acode.docs.recovery");
		open.onerror = () => reject(open.error);
		open.onsuccess = () => {
			const get = open.result
				.transaction("documents")
				.objectStore("documents")
				.get("one");
			get.onsuccess = () => {
				open.result.close();
				resolve(get.result);
			};
			get.onerror = () => reject(get.error);
		};
	});
	expect(raw.source).not.toBeInstanceOf(Blob);
	expect(raw.payload.value.image).not.toBeInstanceOf(Blob);
	const [saved] = await store.list();
	expect(saved.source).toBeInstanceOf(Blob);
	expect(await saved.source!.text()).toBe("source");
	store.close();
});

it("commits a removal issued during a put after that put", async () => {
	const store = await openRecoveryStore();
	const put = store.put(record());
	const remove = store.remove("one");
	await Promise.all([put, remove]);
	expect(await store.list()).toEqual([]);
	await store.close();
});

it("stores a Blob referenced twice once and keeps array holes and Maps", async () => {
	const store = await openRecoveryStore();
	const file = new File(["shared"], "shared.pdf");
	await store.put({
		...record(),
		source: file,
		payload: {
			version: 1,
			kind: "pdf",
			value: { file, list: [1, , 3], map: new Map([["a", 1]]) },
		},
	});
	const [saved] = await store.list();
	const value = saved.payload!.value as {
		file: File;
		list: unknown[];
		map: Map<string, number>;
	};
	expect(value.file.name).toBe("shared.pdf");
	expect(await value.file.text()).toBe("shared");
	expect(value.list).toEqual([1, undefined, 3]);
	expect(value.map.get("a")).toBe(1);
	await store.close();
});
