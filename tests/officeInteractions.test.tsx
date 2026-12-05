// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	waitFor,
	within,
} from "@testing-library/react";
import { useEffect } from "react";
import { WorkspaceContext } from "../src/host/WorkspaceContext";
import { createActionRegistry } from "../src/host/actionRegistry";
import { useActions } from "../src/host/actions";
import type { WorkspaceHost } from "../src/host/types";
import OfficeDocument from "../src/office/OfficeDocument";
import {
	applyTextEdits,
	readTextModel,
	type OfficeTextModel,
} from "../src/office/textModel";

vi.mock("../src/engines/deviceGates", () => ({
	deviceGates: { slides: false, sheets: false },
}));
const mounts = vi.hoisted(() => ({ count: 0, closes: 0 }));
beforeEach(() => {
	vi.stubGlobal("CSS", { escape: (value: string) => value });
	HTMLElement.prototype.scrollIntoView = vi.fn();
});
vi.mock("../src/office/textModel", () => ({
	readTextModel: vi.fn(),
	applyTextEdits: vi.fn(),
}));
vi.mock("../src/App", () => ({
	Loading: () => <div role="status">Opening</div>,
	Message: ({ text }: { text: string }) => <div>{text}</div>,
}));
function Preview({ bytes, active }: { bytes: ArrayBuffer; active: boolean }) {
	useEffect(() => {
		mounts.count++;
		return () => {
			mounts.closes++;
		};
	}, []);
	useActions({ next: () => {} }, {}, active);
	return (
		<div
			data-testid="preview"
			data-active={active}
			data-byte={new Uint8Array(bytes)[0]}
			style={{ overflow: "auto" }}
		/>
	);
}
vi.mock("../src/office/WordPreview", () => ({ default: Preview }));
vi.mock("../src/office/SlidePreview", () => ({ default: Preview }));
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}
async function setup(name = "test.dotx") {
	mounts.count = mounts.closes = 0;
	const sourceBytes = new Uint8Array([1]).buffer;
	const model: OfficeTextModel = {
		sourceBytes,
		kind: name.endsWith("pptx") ? "slides" : "word",
		runs: [
			{
				id: "run",
				index: 0,
				part: "word/document.xml",
				text: "Original",
				section: "Body",
				bold: false,
				italic: false,
				fontSize: "12",
				color: "#000000",
			},
		],
	};
	vi.mocked(readTextModel).mockResolvedValue(model);
	vi.mocked(applyTextEdits)
		.mockReset()
		.mockResolvedValue(new Uint8Array([2]).buffer);
	const registry = createActionRegistry();
	const outer = document.createElement("div"),
		root = outer.attachShadow({ mode: "open" }),
		mount = document.createElement("div");
	document.body.append(outer);
	root.append(mount);
	let save!: (saveAs: boolean) => Promise<void>;
	const host = {
		...registry,
		input: { name },
		root,
		setDirty: vi.fn(),
		isActive: () => true,
		registerSave: vi.fn((fn) => {
			save = fn;
			return () => {};
		}),
		save: vi.fn(async (serialize) => {
			await serialize(name);
			return { uri: "saved", name };
		}),
		dialogs: { error: vi.fn(async () => {}) },
	} as unknown as WorkspaceHost;
	const file = { name, arrayBuffer: async () => sourceBytes } as File;
	const view = render(
		<WorkspaceContext value={host}>
			<OfficeDocument file={file} />
		</WorkspaceContext>,
		{ container: mount },
	);
	await within(mount).findByTestId("preview");
	const execute = async (id: keyof typeof registry.actions) => {
		await act(async () => {
			await registry.actions[id]?.();
		});
	};
	const edit = async (text: string) => {
		await execute("edit-text");
		fireEvent.change(within(mount).getByRole("textbox"), {
			target: { value: text },
		});
	};
	return {
		host,
		registry,
		mount,
		view,
		execute,
		edit,
		save: (as = false) => save(as),
	};
}
it.each(["test.dotx", "test.pptx"])(
	"retains loaded %s preview and position, skips unchanged mode work, and saves current edits through one registration",
	async (name) => {
		const { host, mount, view, execute, edit, save, registry } =
			await setup(name);
		for (const id of ["preview", "edit-text", "fit-width"])
			expect(registry.getToolbar().map((item) => item.id)).not.toContain(id);
		const preview = within(mount).getByTestId("preview");
		preview.scrollTop = 120;
		await execute("preview");
		await execute("edit-text");
		await execute("preview");
		expect(within(mount).getByTestId("preview")).toBe(preview);
		expect(preview.scrollTop).toBe(120);
		expect(applyTextEdits).not.toHaveBeenCalled();
		await edit("Current typing");
		await execute("preview");
		expect(within(mount).getByRole("status").textContent).toContain(
			"Updating preview",
		);
		await waitFor(() => expect(preview.dataset.byte).toBe("2"));
		await execute("edit-text");
		await execute("preview");
		await execute("preview");
		await act(() => save(true));
		expect(applyTextEdits).toHaveBeenCalledOnce();
		expect(vi.mocked(applyTextEdits).mock.calls[0][1].run.text).toBe(
			"Current typing",
		);
		expect(host.registerSave).toHaveBeenCalledOnce();
		expect(host.setDirty).toHaveBeenLastCalledWith(false);
		expect(host.save).toHaveBeenLastCalledWith(expect.any(Function), true);
		expect(mounts.count).toBe(1);
		view.unmount();
		expect(mounts.closes).toBe(1);
	},
);
it("rejects stale preview completion after more typing or close, and preserves dirty edits after cancelled saves", async () => {
	const { host, mount, view, execute, edit, save, registry } = await setup();
	const first = deferred<ArrayBuffer>(),
		second = deferred<ArrayBuffer>();
	vi.mocked(applyTextEdits)
		.mockImplementationOnce(() => first.promise)
		.mockImplementationOnce(() => second.promise);
	await edit("First");
	await execute("preview");
	await waitFor(() => expect(applyTextEdits).toHaveBeenCalledOnce());
	await edit("Second");
	await act(async () => {
		first.resolve(new Uint8Array([3]).buffer);
	});
	expect(within(mount).getByTestId("preview").dataset.byte).toBe("1");
	expect(within(mount).getByRole("textbox")).toHaveProperty("value", "Second");
	vi.mocked(host.save).mockResolvedValueOnce(undefined);
	await act(() => save());
	expect(host.setDirty).toHaveBeenLastCalledWith(true);
	await execute("preview");
	await waitFor(() => expect(applyTextEdits).toHaveBeenCalledTimes(2));
	view.unmount();
	await act(async () => {
		second.resolve(new Uint8Array([4]).buffer);
	});
	expect(registry.getToolbar()).toEqual([]);
	expect(registry.actions.preview).toBeUndefined();
	expect(host.dialogs.error).not.toHaveBeenCalled();
});
