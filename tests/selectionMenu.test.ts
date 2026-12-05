// @vitest-environment jsdom
import { connectSelectionMenu } from "../src/engines/selectionMenu";
import type { EditorSession, SelectionMenuRequest } from "../src/engines/types";
import type { WorkspaceHost } from "../src/host/types";
function fixture() {
	let active = true,
		listener!: (request: SelectionMenuRequest) => Promise<void>;
	const state = { revision: 2, readOnly: false, busy: false, capabilities: {} };
	const session = {
		getState: () => state,
		subscribeSelectionMenu: (fn: typeof listener) => {
			listener = fn;
			return vi.fn();
		},
		clipboard: vi.fn(async (action: string) =>
			action === "copy" ? "Selected text" : undefined,
		),
	} as unknown as EditorSession;
	const host = {
		isActive: () => active,
		dialogs: { busy: false, menu: vi.fn(async () => "cut"), error: vi.fn() },
		clipboard: {
			writeText: vi.fn(async () => {}),
			readText: vi.fn(async () => "Paste"),
		},
	} as unknown as WorkspaceHost;
	const dispose = connectSelectionMenu(
		session,
		host,
		document.createElement("iframe"),
	);
	const run = () =>
		listener({
			x: 10,
			y: 20,
			selection: { revision: 2, value: { from: 1, to: 5 } },
		});
	return {
		host,
		session,
		state,
		run,
		dispose,
		deactivate: () => {
			active = false;
		},
	};
}
it("copies before cutting, and keeps text on clipboard failure or tab switch", async () => {
	const f = fixture();
	await f.run();
	expect(f.host.clipboard!.writeText).toHaveBeenCalledWith("Selected text");
	expect(vi.mocked(f.session.clipboard!).mock.calls.map((c) => c[0])).toEqual([
		"copy",
		"cut",
	]);
	vi.mocked(f.session.clipboard!).mockClear();
	vi.mocked(f.host.clipboard!.writeText).mockRejectedValueOnce(
		Error("Clipboard failed"),
	);
	await f.run();
	expect(f.host.dialogs.error).toHaveBeenCalled();
	expect(vi.mocked(f.session.clipboard!).mock.calls.map((c) => c[0])).toEqual([
		"copy",
	]);
	vi.mocked(f.session.clipboard!).mockClear();
	vi.mocked(f.host.clipboard!.writeText).mockImplementationOnce(async () => {
		f.deactivate();
	});
	await f.run();
	expect(vi.mocked(f.session.clipboard!).mock.calls.map((c) => c[0])).toEqual([
		"copy",
	]);
	f.dispose();
});
it("rejects stale paste and closed-session results without changing document commands", async () => {
	const f = fixture();
	vi.mocked(f.host.dialogs.menu).mockResolvedValue("paste");
	vi.mocked(f.host.clipboard!.readText).mockImplementationOnce(async () => {
		f.state.revision++;
		return "late";
	});
	await f.run();
	expect(f.session.clipboard).not.toHaveBeenCalled();
	f.state.revision = 2;
	vi.mocked(f.host.dialogs.menu).mockImplementationOnce(async () => {
		f.dispose();
		return "cut";
	});
	await f.run();
	expect(f.session.clipboard).not.toHaveBeenCalled();
});
