// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	within,
} from "@testing-library/react";
import * as XLSX from "xlsx";
import { WorkspaceContext } from "../src/host/WorkspaceContext";
import { createActionRegistry } from "../src/host/actionRegistry";
import type { ActionId } from "../src/host/actions";
import type { WorkspaceHost } from "../src/host/types";
import Spreadsheet from "../src/office/Spreadsheet";

let height: number, width: number;
let frames: Map<number, FrameRequestCallback>;
let observers: { notify: () => void; disconnect: ReturnType<typeof vi.fn> }[];
beforeEach(() => {
	height = 900;
	width = 360;
	frames = new Map();
	observers = [];
	let id = 0;
	vi.spyOn(window, "requestAnimationFrame").mockImplementation((fn) => {
		frames.set(++id, fn);
		return id;
	});
	vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
		frames.delete(id);
	});
	vi.stubGlobal(
		"ResizeObserver",
		class {
			disconnect = vi.fn();
			constructor(public notify: () => void) {
				observers.push(this);
			}
			observe() {}
		},
	);
	vi.stubGlobal("CSS", { escape: (value: string) => value });
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
		function (this: HTMLElement) {
			return this.classList.contains("sheet-grid") ? height : 0;
		},
	);
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
		function (this: HTMLElement) {
			return this.classList.contains("sheet-grid") ? width : 0;
		},
	);
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
		function (this: HTMLElement) {
			const scale = Number(this.closest("table")?.style.zoom) || 1;
			return new DOMRect(0, 0, width, height ? 34 * scale : 0);
		},
	);
	HTMLElement.prototype.scrollIntoView = vi.fn();
	HTMLElement.prototype.scrollTo = vi.fn(function (
		this: HTMLElement,
		x: number | ScrollToOptions = {},
		y?: number,
	) {
		if (typeof x === "number") {
			this.scrollLeft = x;
			this.scrollTop = y || 0;
		} else {
			if (x.top !== undefined) this.scrollTop = x.top;
			if (x.left !== undefined) this.scrollLeft = x.left;
		}
	});
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});
async function editCell(
	view: { action(id: "edit-cell"): Promise<unknown>; mount: HTMLElement },
	value: string,
) {
	await view.action("edit-cell");
	const input = view.mount.querySelector<HTMLInputElement>(
		".sheet-input-bar input",
	);
	if (!input) throw Error("The cell input bar did not open.");
	fireEvent.change(input, { target: { value } });
	await act(async () => {
		fireEvent.keyDown(input, { key: "Enter" });
	});
	await frame();
}
async function frame() {
	await act(async () => {
		const batch = [...frames.values()];
		frames.clear();
		for (const fn of batch) fn(performance.now());
	});
}
async function setup(
	recovery?: WorkspaceHost["recovery"],
	length = 1,
	extension = "xlsx",
	access: {
		readOnly?: boolean;
		forceReadOnly?: boolean;
		protected?: boolean;
	} = {},
) {
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(
		book,
		XLSX.utils.aoa_to_sheet(
			Array.from({ length }, (_, i) => [i ? `Row ${i + 1}` : "Original"]),
		),
		"Short",
	);
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([]), "Empty");
	if (access.protected) book.Sheets.Short["!protect"] = { password: "test" };
	const bytes = XLSX.write(book, {
		type: "array",
		bookType: extension === "csv" ? "csv" : "xlsx",
	});
	const file = {
		name: `test.${extension}`,
		arrayBuffer: async () => bytes,
	} as File;
	const outer = document.createElement("div");
	document.body.append(outer);
	const root = outer.attachShadow({ mode: "open" });
	const mount = document.createElement("div");
	root.append(mount);
	const registry = createActionRegistry();
	let capture!: Parameters<NonNullable<WorkspaceHost["registerRecovery"]>>[0];
	let save!: Parameters<WorkspaceHost["registerSave"]>[0];
	let saved!: XLSX.WorkBook;
	const host = {
		...registry,
		registerActions: vi.fn(registry.registerActions),
		root,
		recovery,
		input: { name: file.name, readOnly: access.readOnly },
		isActive: () => true,
		setDirty: vi.fn(),
		registerRecovery: (fn: typeof capture) => {
			capture = fn;
			return () => {};
		},
		registerSave: (fn: typeof save) => {
			save = fn;
			return () => {};
		},
		save: async (write: (name: string) => Promise<ArrayBuffer>) => {
			saved = XLSX.read(await write(file.name), {
				type: "array",
				cellStyles: true,
			});
			return { uri: "test.xlsx", name: file.name };
		},
		dialogs: { busy: false, prompt: vi.fn(async () => null), error: vi.fn() },
	} as unknown as WorkspaceHost;
	const view = render(
		<WorkspaceContext value={host}>
			<Spreadsheet file={file} forceReadOnly={access.forceReadOnly} />
		</WorkspaceContext>,
		{ container: mount },
	);
	const table = (await within(mount).findByRole("grid")) as HTMLTableElement;
	await frame();
	await frame();
	return {
		...view,
		registry,
		host,
		table,
		outer,
		mount,
		rows: () => table.querySelectorAll("[data-sheet-row]").length,
		grid: table.parentElement!,
		cell: (address: string) =>
			mount.querySelector<HTMLElement>(`[aria-label^="${address}: "]`),
		async scroll(row: number, offset = 0) {
			const first = table.querySelector<HTMLElement>("[data-sheet-row]")!;
			const spacer =
				first.previousElementSibling?.querySelector<HTMLElement>("td");
			const base =
				Number(first.dataset.sheetRow) -
				(spacer ? Number.parseFloat(spacer.style.height) / 34 : 0);
			await act(async () => {
				table.parentElement!.scrollTop =
					((row - base) * 34 + offset) * Number(table.style.zoom);
				fireEvent.scroll(table.parentElement!);
			});
			await frame();
		},
		capture: () => capture(),
		async resize(axis: "row" | "column", index: number, count = 1) {
			const handle = mount.querySelector<HTMLElement>(
				`[data-sheet-resize="${axis}"][data-index="${index}"]`,
			)!;
			expect(handle).not.toBeNull();
			const key = axis === "row" ? "ArrowDown" : "ArrowRight";
			await act(async () => {
				for (let i = 0; i < count; i++)
					handle.dispatchEvent(
						new KeyboardEvent("keydown", {
							key,
							bubbles: true,
							composed: true,
						}),
					);
				handle.dispatchEvent(
					new KeyboardEvent("keyup", { key, bubbles: true, composed: true }),
				);
			});
			await frame();
		},
		save: async () => {
			await act(() => save(false));
			return saved;
		},
		async action(id: ActionId) {
			let pending: unknown;
			await act(async () => {
				pending = registry.actions[id]?.();
			});
			await frame();
			await act(async () => {
				await pending;
			});
		},
	};
}

it("fills short sheets at each zoom without changing saved content or recovery edits", async () => {
	const view = await setup();
	expect(view.rows()).toBe(27);
	await view.action("zoom-out");
	expect(view.rows()).toBe(36);
	await view.action("zoom-out");
	expect(view.rows()).toBe(53);
	expect(view.table.style.zoom).toBe("0.5");
	expect(view.host.setDirty).not.toHaveBeenCalledWith(true);
	expect(await view.capture()).toMatchObject({
		dirty: false,
		value: { edits: {}, saved: {} },
	});
	expect((await view.save()).Sheets.Short["!ref"]).toBe("A1");
	const cell = view.cell("A40")!;
	fireEvent.click(cell);
	cell.focus();
	await view.action("zoom-in");
	expect(cell.isConnected).toBe(true);
	expect(cell.getAttribute("aria-selected")).toBe("true");
	await editCell(view, "New value");
	expect((await view.save()).Sheets.Short.A40.v).toBe("New value");
	await view.action("undo");
	expect((await view.save()).Sheets.Short["!ref"]).toBe("A1");
	fireEvent.click(within(view.mount).getByRole("tab", { name: "Empty" }));
	await frame();
	expect(view.rows()).toBe(36);
	await view.action("zoom-out");
	expect(view.rows()).toBe(53);
	expect((await view.save()).Sheets.Empty["!ref"]).toBeUndefined();
});

it.each([
	[250, "xlsx"],
	[1000, "csv"],
	[20000, "xlsx"],
] as const)(
	"scrolls through %i populated rows (%s) with bounded DOM",
	async (length, extension) => {
		const view = await setup(undefined, length, extension);
		const registrations = vi.mocked(view.host.registerActions).mock.calls
			.length;
		for (const row of [90, 100, length - 30, 95, 0]) {
			await view.scroll(row);
			expect(view.cell(`A${row + 1}`)?.textContent).toBe(
				row ? `Row ${row + 1}` : "Original",
			);
			expect(view.rows()).toBeLessThan(60);
			expect((await view.capture()).value).toMatchObject({ topRow: row });
		}
		expect(view.host.setDirty).not.toHaveBeenCalledWith(true);
		const saved = await view.save();
		const sheet = saved.Sheets[saved.SheetNames[0]];
		expect(sheet[`A${length}`].v).toBe(`Row ${length}`);
		expect(sheet["!ref"]).toBe(`A1:A${length}`);
		expect(view.host.registerActions).toHaveBeenCalledTimes(registrations);
	},
);

it.each(["xlsx", "xls", "ods", "csv", "tsv"])(
	"includes %s resizes in history and recovery but only marks writable dimensions dirty",
	async (extension) => {
		const view = await setup(undefined, 250, extension);
		const sheetName = extension === "csv" ? "Sheet1" : "Short";
		const registrations = vi.mocked(view.host.registerActions).mock.calls
			.length;
		await view.resize("row", 0, 10);
		expect(view.host.setDirty).toHaveBeenLastCalledWith(extension === "xlsx");
		expect((await view.capture()).value).toMatchObject({
			dimensions: { [sheetName]: { rows: { 0: 44 } } },
			edits: {},
			saved: {},
		});
		await view.action("undo");
		expect(view.host.setDirty).toHaveBeenLastCalledWith(false);
		await view.action("redo");
		await view.resize("column", 0, 20);
		expect(view.host.setDirty).toHaveBeenLastCalledWith(
			["xlsx", "xls"].includes(extension),
		);
		const saved = await view.save();
		expect(view.host.setDirty).toHaveBeenLastCalledWith(false);
		const name = saved.SheetNames[0];
		if (["xlsx", "xls"].includes(extension))
			expect(saved.Sheets[name]["!cols"]?.[0].wpx).toBe(380);
		if (extension === "xlsx")
			expect(saved.Sheets[name]["!rows"]?.[0].hpt).toBe(33);
		const checkpoint = await view.capture();
		view.unmount();
		const restored = await setup(checkpoint, 250, extension);
		expect(restored.host.setDirty).toHaveBeenLastCalledWith(false);
		expect((await restored.capture()).value).toMatchObject({
			dimensions: { [sheetName]: { rows: { 0: 44 }, columns: { 0: 380 } } },
		});
		const before = await restored.capture();
		await restored.action("undo");
		expect((await restored.capture()).value).toEqual(before.value);
		expect(view.host.registerActions).toHaveBeenCalledTimes(registrations);
	},
);

it.each([{ readOnly: true }, { forceReadOnly: true }, { protected: true }])(
	"allows viewing-only resizing and recovery with %j without enabling content edits",
	async (access) => {
		const view = await setup(undefined, 250, "xlsx", access);
		const registrations = vi.mocked(view.host.registerActions).mock.calls
			.length;
		await view.resize("row", 0, 10);
		await view.resize("column", 0, 20);
		expect(view.host.setDirty).toHaveBeenLastCalledWith(false);
		expect(
			view.registry.getToolbar().find((item) => item.id === "undo")?.disabled,
		).toBe(false);
		await view.action("undo");
		expect((await view.capture()).value).toMatchObject({
			dimensions: { Short: { rows: { 0: 44 } } },
		});
		await view.action("redo");
		for (const action of ["edit-cell", "comment", "clear-cell"] as const) {
			expect(
				view.registry.getToolbar().find((item) => item.id === action)?.disabled,
			).toBe(true);
			await view.action(action);
		}
		expect(view.host.dialogs.prompt).not.toHaveBeenCalled();
		const checkpoint = await view.capture();
		expect(checkpoint).toMatchObject({
			dirty: false,
			value: {
				dimensions: { Short: { rows: { 0: 44 }, columns: { 0: 380 } } },
				edits: {},
				saved: {},
				savedDimensions: {},
			},
		});
		if (!access.protected)
			await expect(view.save()).rejects.toThrow(/read-only/);
		expect(view.host.registerActions).toHaveBeenCalledTimes(registrations);
		view.unmount();
		const restored = await setup(checkpoint, 250, "xlsx", access);
		expect(await restored.capture()).toEqual(checkpoint);
		expect(restored.host.setDirty).toHaveBeenLastCalledWith(false);
		await restored.action("undo");
		expect(await restored.capture()).toEqual(checkpoint);
	},
);

it("saves editable-sheet dimensions while protected-sheet resizes stay in recovery only", async () => {
	const view = await setup(undefined, 250, "xlsx", { protected: true });
	await view.resize("row", 0, 10);
	await view.resize("column", 0, 20);
	expect(view.host.setDirty).toHaveBeenLastCalledWith(false);
	await act(async () => {
		fireEvent.click(within(view.mount).getByRole("tab", { name: "Empty" }));
	});
	await frame();
	await editCell(view, "Changed");
	await view.resize("row", 0, 10);
	await view.resize("column", 0, 20);
	await act(async () => {
		fireEvent.click(within(view.mount).getByRole("tab", { name: "Short" }));
	});
	await frame();
	await view.resize("row", 1, 10);
	expect(view.host.setDirty).toHaveBeenLastCalledWith(true);
	const saved = await view.save();
	expect(saved.Sheets.Short["!rows"]).toBeUndefined();
	expect(saved.Sheets.Short["!cols"]).toBeUndefined();
	expect(saved.Sheets.Short.A1.v).toBe("Original");
	expect(saved.Sheets.Empty.A1.v).toBe("Changed");
	expect(saved.Sheets.Empty["!rows"]?.[0].hpt).toBe(33);
	expect(saved.Sheets.Empty["!cols"]?.[0].wpx).toBe(380);
	expect(view.host.setDirty).toHaveBeenLastCalledWith(false);
	await view.action("undo"); // Viewing preference after the saved editable changes.
	expect(view.host.setDirty).toHaveBeenLastCalledWith(false);
	await view.action("undo"); // Persistent column width.
	expect(view.host.setDirty).toHaveBeenLastCalledWith(true);
	await view.action("redo");
	expect(view.host.setDirty).toHaveBeenLastCalledWith(false);
});

it("keeps resized baselines through cancelled/failed saves and blocks resizing during writing", async () => {
	const view = await setup();
	await view.resize("row", 0, 10);
	let finish!: (result: { uri: string; name: string } | undefined) => void;
	view.host.save = vi.fn(
		() =>
			new Promise<Awaited<ReturnType<WorkspaceHost["save"]>>>((resolve) => {
				finish = resolve;
			}),
	);
	let pending!: Promise<XLSX.WorkBook>;
	act(() => {
		pending = view.save();
	});
	await act(async () => {
		finish(undefined);
		await pending;
	});
	expect(view.host.setDirty).toHaveBeenLastCalledWith(true);
	const writeError = Error("Write failed");
	view.host.save = vi.fn(async () => {
		throw writeError;
	});
	await expect(view.save()).rejects.toThrow("Write failed");
	expect(view.host.setDirty).toHaveBeenLastCalledWith(true);
	view.host.save = vi.fn(
		() =>
			new Promise<Awaited<ReturnType<WorkspaceHost["save"]>>>((resolve) => {
				finish = resolve;
			}),
	);
	act(() => {
		pending = view.save();
	});
	// Resizing is disabled while serializing; it cannot change the captured snapshot.
	await view.resize("row", 0, 10);
	await act(async () => {
		finish({ uri: "test.xlsx", name: "test.xlsx" });
		await pending;
	});
	expect((await view.capture()).value).toMatchObject({
		dimensions: { Short: { rows: { 0: 44 } } },
		savedDimensions: { Short: { rows: { 0: 44 } } },
	});
	expect(view.host.setDirty).toHaveBeenLastCalledWith(false);
	await view.resize("row", 0, 1);
	expect(view.host.setDirty).toHaveBeenLastCalledWith(true);
});

it("edits, comments, finds and navigates beyond row 100 without losing history or focus", async () => {
	const view = await setup(undefined, 1000);
	await view.scroll(95);
	const cell = view.cell("A100")!;
	fireEvent.click(cell);
	cell.focus();
	fireEvent.keyDown(cell, { key: "ArrowDown" });
	await frame();
	expect(view.cell("A101")?.getAttribute("aria-selected")).toBe("true");
	expect(view.cell("A101")?.getRootNode()).toHaveProperty(
		"activeElement",
		view.cell("A101"),
	);
	await editCell(view, "=1+2");
	vi.mocked(view.host.dialogs.prompt).mockResolvedValueOnce("A comment");
	await view.action("comment");
	let saved = await view.save();
	expect(saved.Sheets.Short.A101.f).toBe("1+2");
	expect(saved.Sheets.Short.A101.c?.[0].t).toBe("A comment");
	await view.action("undo");
	expect(view.host.setDirty).toHaveBeenLastCalledWith(true);
	await view.action("redo");
	expect(view.host.setDirty).toHaveBeenLastCalledWith(false);
	vi.mocked(view.host.dialogs.prompt).mockResolvedValueOnce("Row 950");
	await view.action("find");
	expect(view.cell("A950")?.getAttribute("aria-selected")).toBe("true");
	const before = (await view.capture()).value as { topRow: number };
	await view.action("previous");
	expect((await view.capture()).value).toMatchObject({
		topRow: before.topRow - 100,
	});
	await view.action("next");
	expect((await view.capture()).value).toMatchObject({ topRow: before.topRow });
	vi.mocked(view.host.dialogs.prompt).mockResolvedValueOnce("A1048576");
	await view.action("go-to");
	expect(view.cell("A1048576")?.getAttribute("aria-selected")).toBe("true");
	expect(view.rows()).toBeLessThan(60);
	expect(view.table.querySelector('[data-sheet-row="1048576"]')).toBeNull();
	saved = await view.save();
	expect(saved.Sheets.Short["!ref"]).toBe("A1:A1000");
});

it("rebases large windows in both directions and preserves the row and sub-row offset through zoom", async () => {
	const view = await setup(undefined, 20000);
	for (const row of [9510, 14500, 9510, 5010, 510]) {
		await view.scroll(row, 11);
		expect((await view.capture()).value).toMatchObject({
			topRow: row,
			rowOffset: 11,
		});
		expect(view.cell(`A${row + 1}`)).not.toBeNull();
		expect(view.rows()).toBeLessThan(60);
	}
	await view.action("zoom-out");
	await view.action("zoom-out");
	expect((await view.capture()).value).toMatchObject({
		topRow: 510,
		rowOffset: 11,
	});
	expect(view.rows()).toBeLessThan(80);
	expect(view.host.setDirty).not.toHaveBeenCalledWith(true);
});

it("extends blank rows as you scroll, fills tall viewports and keeps display rows out of saves", async () => {
	height = 4000;
	const view = await setup();
	await view.action("zoom-out");
	await view.action("zoom-out");
	expect(view.rows()).toBe(236);
	await view.scroll(8);
	expect(view.cell("A240")).not.toBeNull();
	await view.scroll(100);
	expect(view.cell("A330")).not.toBeNull();
	expect((await view.save()).Sheets.Short["!ref"]).toBe("A1");
	expect(view.host.setDirty).not.toHaveBeenCalledWith(true);
});

it.each([false, true])(
	"restores %s legacy-page checkpoint, survives hidden tabs and cleans up pending zoom",
	async (legacy) => {
		const view = await setup({
			version: 1,
			kind: "spreadsheet",
			value: {
				edits: { Short: { A600: { input: "Recovered" } } },
				saved: {},
				sheet: "Short",
				selected: legacy ? "A600" : "A1",
				column: 0,
				zoom: 0.5,
				left: 50,
				...(legacy ? { row: 5, top: 56 } : { topRow: 503, rowOffset: 10 }),
			},
		});
		expect((await view.capture()).value).toMatchObject({
			topRow: 503,
			rowOffset: 10,
			left: 50,
		});
		expect(view.host.setDirty).toHaveBeenLastCalledWith(true);
		const observer = observers.at(-1)!;
		height = 0;
		observer.notify();
		await frame();
		expect((await view.capture()).value).toMatchObject({
			topRow: 503,
			rowOffset: 10,
		});
		height = 1500;
		// A hidden WebView may clamp its scroll offset before the visible layout returns.
		view.grid.scrollTop = 0;
		observer.notify();
		observer.notify();
		observer.notify();
		expect(frames.size).toBe(1);
		await frame();
		expect((await view.capture()).value).toMatchObject({
			topRow: 503,
			rowOffset: 10,
		});
		view.outer.remove();
		height = 2000;
		observer.notify();
		await frame();
		document.body.append(view.outer);
		observer.notify();
		await frame();
		expect((await view.save()).Sheets.Short.A600.v).toBe("Recovered");
		let pending: unknown;
		act(() => {
			pending = view.registry.actions["zoom-in"]?.();
		});
		view.unmount();
		await pending;
		expect(observer.disconnect).toHaveBeenCalledOnce();
		expect(frames.size).toBe(0);
	},
);
