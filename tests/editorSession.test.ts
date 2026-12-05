import { describe, expect, it, vi } from "vitest";
import { createSessionSave } from "../src/engines/saveSession";
import type { EditorSession, EditorState } from "../src/engines/types";
import type { WorkspaceHost } from "../src/host/types";
import { contentState } from "../src/engines/contentState";

function fixture() {
	let revision = 1;
	const listeners = new Set<() => void>();
	const state = (): EditorState => ({
		revision,
		readOnly: false,
		busy: false,
		capabilities: {},
	});
	const session = {
		ready: Promise.resolve(),
		getState: state,
		subscribe: (fn: () => void) => {
			listeners.add(fn);
			return () => listeners.delete(fn);
		},
		serialize: vi.fn(async (_name: string, revision: number) => ({
			revision,
			bytes: new ArrayBuffer(1),
		})),
	} as unknown as EditorSession;
	const host = {
		setDirty: vi.fn(),
		save: vi.fn(async (serialize: (name: string) => Promise<ArrayBuffer>) => {
			await serialize("original.docx");
			return { uri: "original", name: "original.docx" };
		}),
	} as unknown as WorkspaceHost;
	const saver = createSessionSave(session, host);
	const edit = () => {
		revision++;
		for (const fn of listeners) fn();
	};
	return { session, host, saver, edit };
}

describe("engine revision saves", () => {
	it("uses engine content equality after Undo and retains newer edits after acknowledging I/O", async () => {
		const f = fixture(),
			content = contentState("original");
		let value = "original";
		const originalState = f.session.getState;
		f.session.getState = () => ({
			...originalState(),
			dirty: content.isDirty(value),
		});
		f.host.input = { name: "test.docx", uri: "original" };
		f.session.serialize = vi.fn(async (_name, revision) => {
			content.prepare(revision, value);
			return { revision, bytes: new ArrayBuffer(1) };
		});
		f.session.acknowledgeSave = async (revision) => {
			content.acknowledge(revision);
		};
		value = "first";
		f.edit();
		vi.mocked(f.host.save).mockImplementationOnce(async (serialize) => {
			await serialize("test.docx");
			value = "second";
			f.edit();
			return { uri: "saved", name: "test.docx" };
		});
		await f.saver.save();
		expect(f.host.setDirty).toHaveBeenLastCalledWith(true);
		value = "first";
		f.edit();
		expect(f.host.setDirty).toHaveBeenLastCalledWith(false);
	});
	it("coalesces Save while the engine is still becoming ready", async () => {
		const f = fixture();
		let ready!: () => void;
		Object.defineProperty(f.session, "ready", {
			value: new Promise<void>((resolve) => {
				ready = resolve;
			}),
		});
		const first = f.saver.save();
		const second = f.saver.save();
		ready();
		await Promise.all([first, second]);
		expect(f.host.save).toHaveBeenCalledTimes(1);
	});
	it("serializes only on Save using the latest revision and selected filename", async () => {
		const f = fixture();
		f.edit();
		f.edit();
		expect(f.session.serialize).not.toHaveBeenCalled();
		await f.saver.save();
		expect(f.session.serialize).toHaveBeenCalledWith("original.docx", 3);
		expect(f.host.setDirty).toHaveBeenLastCalledWith(false);
	});
	it("retains edits after cancellation or write failure", async () => {
		const f = fixture();
		f.edit();
		vi.mocked(f.host.save).mockResolvedValueOnce(undefined);
		await f.saver.save(true);
		expect(f.session.serialize).not.toHaveBeenCalled();
		expect(f.host.setDirty).toHaveBeenLastCalledWith(true);
		vi.mocked(f.host.save).mockRejectedValueOnce(Error("Write failed"));
		await expect(f.saver.save()).rejects.toThrow("Write failed");
		expect(f.host.setDirty).toHaveBeenLastCalledWith(true);
	});
	it("rejects serialization made obsolete by an edit", async () => {
		const f = fixture();
		f.edit();
		vi.mocked(f.session.serialize).mockImplementation(
			async (_name, revision) => {
				f.edit();
				return { revision, bytes: new ArrayBuffer(1) };
			},
		);
		await expect(f.saver.save()).rejects.toThrow("document changed");
		expect(f.host.setDirty).toHaveBeenLastCalledWith(true);
	});
	it("only marks the written revision saved when typing continues during I/O", async () => {
		const f = fixture();
		f.edit();
		vi.mocked(f.host.save).mockImplementationOnce(async (serialize) => {
			await serialize("other.docx");
			f.edit();
			return { uri: "other", name: "other.docx" };
		});
		await f.saver.save(true);
		expect(f.session.serialize).toHaveBeenCalledWith("other.docx", 2);
		expect(f.host.setDirty).toHaveBeenLastCalledWith(true);
	});
	it("does not publish stale dirty state after disposal", async () => {
		const f = fixture();
		f.edit();
		vi.mocked(f.host.save).mockImplementationOnce(async (serialize) => {
			await serialize("original.docx");
			f.saver.dispose();
			vi.mocked(f.host.setDirty).mockClear();
			return { uri: "original", name: "original.docx" };
		});
		await f.saver.save();
		f.edit();
		expect(f.host.setDirty).not.toHaveBeenCalled();
	});
});
