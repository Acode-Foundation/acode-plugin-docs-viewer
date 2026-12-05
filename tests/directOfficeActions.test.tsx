// @vitest-environment jsdom
import { render, waitFor, act, cleanup } from "@testing-library/react";
import DirectOffice from "../src/engines/DirectOffice";
import { WorkspaceContext } from "../src/host/WorkspaceContext";
import { createActionRegistry } from "../src/host/actionRegistry";
import type { WorkspaceHost } from "../src/host/types";
const mock = vi.hoisted(() => ({
	revision: 0,
	calls: [] as string[],
	listeners: new Set<() => void>(),
}));
vi.mock("../src/engines/frameSession", () => ({
	FrameSession: class {
		ready = Promise.resolve();
		getState = () => ({
			revision: mock.revision,
			readOnly: false,
			busy: false,
			pendingInput: mock.revision === 0,
			capabilities: {
				bold: { enabled: true },
				"speaker-notes": { enabled: true },
			},
		});
		subscribe = (fn: () => void) => {
			mock.listeners.add(fn);
			return () => mock.listeners.delete(fn);
		};
		commit = async () => {
			mock.calls.push("commit");
			mock.revision = 1;
			mock.listeners.forEach((fn) => fn());
		};
		captureSelection = async () => {
			mock.calls.push("capture:" + mock.revision);
			return { revision: mock.revision, value: {} };
		};
		restoreSelection = async (selection: { revision: number }) => {
			expect(selection.revision).toBe(mock.revision);
			mock.calls.push("restore");
		};
		execute = async (id: string) => {
			mock.calls.push(id);
		};
		dispose = () => mock.listeners.clear();
	},
}));
afterEach(cleanup);
it("commits pending cell input before capturing a toolbar action selection, without host command registration", async () => {
	const registry = createActionRegistry();
	const host = {
		...registry,
		input: { name: "test.xlsx" },
		assetUrl: async () => "/sheets.html",
		isActive: () => true,
		setDirty: vi.fn(),
		registerSave: () => () => {},
		dialogs: { busy: false, error: vi.fn() },
		executeAction: async (id: keyof typeof registry.actions) =>
			registry.actions[id]?.(),
	} as unknown as WorkspaceHost;
	const file = {
		name: "test.xlsx",
		arrayBuffer: async () => new ArrayBuffer(0),
	} as File;
	render(
		<WorkspaceContext value={host}>
			<DirectOffice file={file} kind="sheets" fallback={null} />
		</WorkspaceContext>,
	);
	await waitFor(() => expect(registry.actions.bold).toBeTypeOf("function"));
	await act(() => host.executeAction("bold"));
	expect(mock.calls).toEqual([
		"commit",
		"capture:1",
		"capture:1",
		"restore",
		"bold",
	]);
	expect(host.setDirty).toHaveBeenLastCalledWith(true);
	mock.calls.length = 0;
	await act(() => host.executeAction("speaker-notes"));
	expect(mock.calls).toEqual(["speaker-notes"]);
	expect(mock.revision).toBe(1);
});
