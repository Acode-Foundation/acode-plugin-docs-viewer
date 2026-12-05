// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	within,
} from "@testing-library/react";
import { useState } from "react";
import * as XLSX from "xlsx";
import { WorkspaceContext } from "../src/host/WorkspaceContext";
import { createActionRegistry } from "../src/host/actionRegistry";
import type { ActionId } from "../src/host/actions";
import { useActions, useSaveAction } from "../src/host/actions";
import { toolbar, toolbarIds } from "../src/host/toolbar";
import Icon from "../src/components/Icon";
import type { WorkspaceHost } from "../src/host/types";
import DocumentToolbar from "../src/components/DocumentToolbar";
import TextEditor from "../src/office/TextEditor";
import Spreadsheet from "../src/office/Spreadsheet";
import type { OfficeTextModel } from "../src/office/textModel";

beforeEach(() => {
	HTMLElement.prototype.scrollIntoView = vi.fn();
	vi.stubGlobal("CSS", { escape: (value: string) => value });
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});
function setup() {
	const outer = document.createElement("div");
	document.body.append(outer);
	const root = outer.attachShadow({ mode: "open" });
	const mount = document.createElement("div");
	root.append(mount);
	const registry = createActionRegistry();
	const host = {
		...registry,
		root,
		input: { name: "test.docx" },
		isActive: () => true,
		executeAction: vi.fn(async (id: ActionId) => {
			await registry.actions[id]?.();
		}),
		setDirty: vi.fn(),
		registerSave: () => () => {},
		dialogs: {
			busy: false,
			prompt: vi.fn(async () => null),
			fields: vi.fn(async () => null),
			color: vi.fn(async () => null),
		},
	} as unknown as WorkspaceHost;
	return { host, registry, mount };
}
it("merges view actions into one row, updates states and handlers, and removes stale controls", async () => {
	const { host, mount, registry } = setup();
	const find = vi.fn();
	function View({ editing, locked }: { editing: boolean; locked: boolean }) {
		useActions(
			{ select: () => {}, find },
			toolbar({ select: { pressed: !editing }, find: {} }),
		);
		return editing ? <Edit locked={locked} /> : null;
	}
	function Edit({ locked }: { locked: boolean }) {
		useActions(
			{ format: () => find("format") },
			toolbar({ format: { disabled: locked } }),
		);
		return null;
	}
	const content = (editing: boolean, locked = false) => (
		<WorkspaceContext value={host}>
			<DocumentToolbar />
			<View editing={editing} locked={locked} />
		</WorkspaceContext>
	);
	const view = render(content(false), { container: mount });
	expect(within(mount).getAllByRole("toolbar")).toHaveLength(1);
	expect(
		within(mount)
			.getByRole("button", { name: "Select" })
			.getAttribute("aria-pressed"),
	).toBe("true");
	view.rerender(content(true, true));
	expect(
		(within(mount).getByRole("button", { name: "Format" }) as HTMLButtonElement)
			.disabled,
	).toBe(true);
	await act(() => host.executeAction("format"));
	expect(find).not.toHaveBeenCalled();
	view.rerender(content(true));
	await act(() => {
		fireEvent.click(within(mount).getByRole("button", { name: "Format" }));
	});
	expect(find).toHaveBeenCalledWith("format");
	view.rerender(content(false));
	expect(within(mount).queryByRole("button", { name: "Format" })).toBeNull();
	expect(registry.actions.format).toBeUndefined();
	expect(
		within(mount).queryByRole("button", {
			name: /save|undo|redo|menu|export|template/i,
		}),
	).toBeNull();
	view.unmount();
	expect(registry.getToolbar()).toEqual([]);
});
it("supports one keyboard tab stop, skips disabled tools, and scrolls focused tools into view", () => {
	const { host, mount, registry } = setup();
	const registration = registry.registerActions(
		{ select: () => {}, pen: () => {}, text: () => {} },
		toolbar({ select: {}, pen: { disabled: true }, text: {} }),
	);
	render(
		<WorkspaceContext value={host}>
			<DocumentToolbar />
		</WorkspaceContext>,
		{ container: mount },
	);
	const select = within(mount).getByRole("button", { name: "Select" }),
		text = within(mount).getByRole("button", { name: "Text" });
	act(() => select.focus());
	fireEvent.keyDown(select, { key: "ArrowRight" });
	expect(host.root.activeElement).toBe(text);
	expect(text.tabIndex).toBe(0);
	expect(select.tabIndex).toBe(-1);
	expect(text.scrollIntoView).toHaveBeenCalledWith({
		block: "nearest",
		inline: "nearest",
	});
	fireEvent.keyDown(text, { key: "Home" });
	expect(host.root.activeElement).toBe(select);
	fireEvent.keyDown(select, { key: "End" });
	expect(host.root.activeElement).toBe(text);
	const initial = registry.getToolbar(),
		handler = registry.actions.select;
	act(() =>
		registration.updateToolbar(
			toolbar({
				select: { expanded: true },
				pen: { disabled: true },
				text: {},
			}),
		),
	);
	expect(registry.getToolbar()).not.toBe(initial);
	expect(select.getAttribute("aria-expanded")).toBe("true");
	const expanded = registry.getToolbar();
	act(() =>
		registration.updateToolbar(
			toolbar({
				select: { expanded: true },
				pen: { disabled: true },
				text: { group: "document" },
			}),
		),
	);
	expect(registry.getToolbar()).not.toBe(expanded);
	expect(text.closest("[data-action]")?.getAttribute("data-group-start")).toBe(
		"true",
	);
	expect(registry.actions.select).toBe(handler);
});
it("keeps search and navigation callable without duplicate document toolbar buttons", async () => {
	const { host, mount, registry } = setup();
	const next = vi.fn(),
		find = vi.fn();
	registry.registerActions(
		{ next, "zoom-in": next, "go-to": next, format: next, find },
		toolbar({ next: {}, "zoom-in": {}, "go-to": {}, format: {}, find: {} }),
	);
	render(
		<WorkspaceContext value={host}>
			<DocumentToolbar />
		</WorkspaceContext>,
		{ container: mount },
	);
	expect(
		within(mount)
			.getAllByRole("button")
			.map((button) => button.getAttribute("aria-label")),
	).toEqual(["Format"]);
	await host.executeAction("next");
	expect(next).toHaveBeenCalledOnce();
	await host.executeAction("find");
	expect(find).toHaveBeenCalledOnce();
});
it("formats the selected Word field through native dialogs without losing its caret; cancellation keeps edits intact", async () => {
	const { host, mount } = setup();
	const model: OfficeTextModel = {
		kind: "word",
		sourceBytes: new ArrayBuffer(0),
		runs: [0, 1].map((index) => ({
			id: String(index),
			part: "word/document.xml",
			index,
			section: "Body",
			text: `Text ${index}`,
			bold: false,
			italic: false,
			color: "#000000",
			fontSize: "12",
		})),
	};
	const edit = vi.fn();
	function Editor({ disabled }: { disabled: boolean }) {
		const [selected, select] = useState("0");
		return (
			<TextEditor
				model={model}
				edits={{}}
				onEdit={edit}
				disabled={disabled}
				selected={selected}
				onSelect={select}
			/>
		);
	}
	const content = (disabled = false) => (
		<WorkspaceContext value={host}>
			<DocumentToolbar />
			<Editor disabled={disabled} />
		</WorkspaceContext>
	);
	const view = render(content(), { container: mount });
	const field = within(mount).getAllByRole("textbox")[1] as HTMLTextAreaElement;
	act(() => {
		field.focus();
		field.setSelectionRange(1, 4);
	});
	const format = within(mount).getByRole("button", { name: "Format" });
	expect(fireEvent.mouseDown(format, { button: 0 })).toBe(false);
	await act(() => {
		fireEvent.click(format);
	});
	expect(host.root.activeElement).toBe(field);
	expect([field.selectionStart, field.selectionEnd]).toEqual([1, 4]);
	expect(host.dialogs.fields).toHaveBeenCalledWith(
		"Text formatting",
		expect.any(Array),
		{ changedOnly: true },
	);
	expect(edit).not.toHaveBeenCalled();
	vi.mocked(host.dialogs.fields).mockResolvedValueOnce({
		bold: true,
		italic: false,
		size: "18",
	});
	await act(() => {
		fireEvent.click(format);
	});
	expect(edit).toHaveBeenCalledWith(
		"1",
		expect.objectContaining({ text: "Text 1", bold: true, fontSize: "18" }),
	);
	let finish!: (value: string) => void;
	vi.mocked(host.dialogs.prompt).mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finish = resolve;
			}),
	);
	let pending!: Promise<unknown>;
	act(() => {
		pending = host.executeAction("comment");
	});
	expect(host.dialogs.prompt).toHaveBeenLastCalledWith(
		"Add comment · Body text 2",
		"",
		"textarea",
	);
	act(() => within(mount).getAllByRole("textbox")[0].focus());
	edit.mockClear();
	await act(async () => {
		finish("Obsolete comment");
		await pending;
	});
	expect(edit).not.toHaveBeenCalled();
	view.rerender(content(true));
	expect((format as HTMLButtonElement).disabled).toBe(true);
});
it.each(["xlsx", "csv"])(
	"edits the selected %s cell and exposes comments only when supported",
	async (extension) => {
		// The virtual grid waits for a visible layout before mounting cells.
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(360);
		const { host, mount } = setup();
		const book = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(
			book,
			XLSX.utils.aoa_to_sheet([["First", "Second"]]),
			"Data",
		);
		const bytes = XLSX.write(book, {
			bookType: extension as "xlsx" | "csv",
			type: "array",
		});
		const file = {
			name: `test.${extension}`,
			arrayBuffer: async () => new Uint8Array(bytes).buffer,
		} as File;
		render(
			<WorkspaceContext value={host}>
				<DocumentToolbar />
				<Spreadsheet file={file} />
			</WorkspaceContext>,
			{ container: mount },
		);
		const cell = await within(mount).findByRole("gridcell", { name: /^B1:/ });
		fireEvent.click(cell);
		await act(() => {
			fireEvent.click(within(mount).getByRole("button", { name: "Edit cell" }));
		});
		expect(host.dialogs.prompt).not.toHaveBeenCalled();
		const input = within(mount).getByRole("textbox", {
			name: "Value or formula · B1",
		}) as HTMLInputElement;
		expect(input.value).toBe("Second");
		expect(cell.getAttribute("aria-selected")).toBe("true");
		const undo = within(mount).getByRole("button", {
			name: "Undo",
		}) as HTMLButtonElement;
		const redo = within(mount).getByRole("button", {
			name: "Redo",
		}) as HTMLButtonElement;
		expect(undo.disabled).toBe(true);
		expect(redo.disabled).toBe(true);
		fireEvent.change(input, { target: { value: "Edited" } });
		await act(() => fireEvent.keyDown(input, { key: "Enter" }));
		expect(undo.disabled).toBe(false);
		expect(host.setDirty).toHaveBeenLastCalledWith(true);
		await act(() => fireEvent.click(undo));
		expect(host.setDirty).toHaveBeenLastCalledWith(false);
		expect(redo.disabled).toBe(false);
		await act(() => fireEvent.click(redo));
		await act(() => host.executeAction("edit-cell"));
		const reopened = within(mount).getByRole("textbox", {
			name: "Value or formula · B1",
		});
		fireEvent.change(reopened, { target: { value: "Second" } });
		await act(() => fireEvent.keyDown(reopened, { key: "Enter" }));
		expect(host.setDirty).toHaveBeenLastCalledWith(false);
		expect(!!within(mount).queryByRole("button", { name: "Add comment" })).toBe(
			extension === "xlsx",
		);
		if (extension === "xlsx") {
			vi.mocked(host.dialogs.prompt).mockResolvedValueOnce(
				"First line\nSecond line",
			);
			await act(() => host.executeAction("comment"));
			expect(host.dialogs.prompt).toHaveBeenLastCalledWith(
				"Add comment · Data!B1",
				"",
				"textarea",
				{ capitalize: false },
			);
			expect(
				within(mount).getByRole("button", { name: "Edit comment" }),
			).toBeTruthy();
			await act(() => host.executeAction("comment"));
			expect(host.dialogs.prompt).toHaveBeenLastCalledWith(
				"Edit comment · Data!B1",
				"First line\nSecond line",
				"textarea",
				{ capitalize: false },
			);
			await act(() => fireEvent.click(undo));
			expect(
				within(mount).getByRole("button", { name: "Add comment" }),
			).toBeTruthy();
		}
		expect(
			within(mount).getByRole("tab", {
				name: extension === "xlsx" ? "Data" : "Sheet1",
			}),
		).toBeTruthy();
	},
);

it("keeps handlers and Save registered while callbacks, selection, protection and busy state change", async () => {
	const { host, mount, registry } = setup();
	const register = vi.spyOn(host, "registerActions");
	let save!: (saveAs: boolean) => Promise<boolean>;
	const dispose = vi.fn();
	host.registerSave = vi.fn((fn) => {
		save = fn;
		return dispose;
	});
	const called = vi.fn();
	function Editor({ value, busy }: { value: string; busy: boolean }) {
		useActions(
			{ format: () => called(value) },
			toolbar({ format: { disabled: busy, label: value } }),
		);
		useSaveAction(async (saveAs) => {
			if (!busy) called(value, saveAs);
			return !busy;
		});
		return null;
	}
	const content = (value: string, busy = false) => (
		<WorkspaceContext value={host}>
			<Editor value={value} busy={busy} />
		</WorkspaceContext>
	);
	const view = render(content("initial"), { container: mount });
	const handler = registry.actions.format;
	view.rerender(content("latest", true));
	await handler?.();
	await save(false);
	expect(called).not.toHaveBeenCalled();
	view.rerender(content("latest"));
	await handler?.();
	await save(true);
	expect(called.mock.calls).toEqual([["latest"], ["latest", true]]);
	expect(registry.actions.format).toBe(handler);
	expect(register).toHaveBeenCalledOnce();
	expect(host.registerSave).toHaveBeenCalledOnce();
	view.unmount();
	expect(dispose).toHaveBeenCalledOnce();
	expect(registry.actions.format).toBeUndefined();
	called.mockClear();
	await handler?.();
	expect(called).not.toHaveBeenCalled();
});

it("renders real action glyphs and a live numeric dropdown without replacing handlers", () => {
	const { host, mount, registry } = setup();
	const actions = Object.fromEntries(toolbarIds.map((id) => [id, () => {}]));
	const catalog = toolbar(Object.fromEntries(toolbarIds.map((id) => [id, {}])));
	// Also validate icons for actions intentionally hidden by DocumentToolbar.
	const glyphs = render(
		<>
			{Object.entries(catalog).map(([id, item]) => (
				<span key={id} data-icon-action={id}>
					<Icon name={item.icon} />
				</span>
			))}
		</>,
	);
	for (const id of toolbarIds) {
		const svg = glyphs.container.querySelector(
			`[data-icon-action="${id}"] svg`,
		);
		expect(
			svg?.querySelector("path,rect,line,circle,polyline,polygon"),
			id,
		).toBeTruthy();
	}
	glyphs.unmount();
	const registration = registry.registerActions(actions, {
		...catalog,
		format: { ...catalog.format!, value: "12" },
		"go-to": { ...catalog["go-to"]!, icon: "cell", label: "Go to cell (A1)" },
	});
	render(
		<WorkspaceContext value={host}>
			<DocumentToolbar />
		</WorkspaceContext>,
		{ container: mount },
	);
	for (const [id, glyph] of Object.entries({
		bold: "bold",
		italic: "italic",
		text: "type",
		"text-color": "baseline",
		"page-break": "between-horizontal-start",
		"object-layout": "text-wrap",
		"clear-cell": "eraser",
		"go-to": "locate-fixed",
		"insert-shape": "shapes",
		"merge-cells": "table-cells-merge",
		"unmerge-cells": "table-cells-split",
	})) {
		const svg = mount.querySelector(`[data-action="${id}"] svg`)!;
		expect(
			svg.classList.contains(`lucide-${glyph}`),
			`${id}: ${svg.outerHTML}`,
		).toBe(true);
		expect(
			svg.querySelectorAll("path,rect,line,circle").length,
		).toBeGreaterThan(0);
	}
	const number = mount.querySelector('[data-action="format"] button')!;
	expect(number.textContent).toBe("12");
	expect(number.querySelector(".lucide-chevron-down")).not.toBeNull();
	expect(number.querySelector(".lucide-case-sensitive")).toBeNull();
	expect(number.getAttribute("aria-haspopup")).toBe("dialog");
	const handler = registry.actions.format;
	act(() => registration.updateToolbar(toolbar({ format: { value: "—" } })));
	expect(number.textContent).toBe("—");
	expect(registry.actions.format).toBe(handler);
});

it("pins Placement before Delete only when applicable and preserves tools, scroll and keyboard navigation", () => {
	const { host, mount, registry } = setup();
	const registration = registry.registerActions(
		{ bold: () => {}, "object-layout": () => {}, "delete-object": () => {} },
		toolbar({ bold: {} }),
	);
	render(
		<WorkspaceContext value={host}>
			<DocumentToolbar />
		</WorkspaceContext>,
		{ container: mount },
	);
	expect(mount.querySelector(".tool-toolbar__end")).toBeNull();
	const tools = mount.querySelector<HTMLElement>(".tool-toolbar__content")!;
	tools.scrollLeft = 48;
	act(() =>
		registration.updateToolbar(
			toolbar({ bold: {}, "object-layout": {}, "delete-object": {} }),
		),
	);
	const slot = mount.querySelector(".tool-toolbar__end")!;
	expect(tools.scrollLeft).toBe(48);
	const remove = within(slot as HTMLElement).getByRole("button", {
		name: "Delete object",
	});
	expect(
		within(slot as HTMLElement)
			.getAllByRole("button")
			.map((button) => button.getAttribute("aria-label")),
	).toEqual(["Object placement", "Delete object"]);
	expect(tools.querySelector('[data-action="object-layout"]')).toBeNull();
	const bold = within(mount).getByRole("button", { name: "Bold" });
	act(() => bold.focus());
	fireEvent.keyDown(bold, { key: "End" });
	expect(host.root.activeElement).toBe(remove);
	expect(remove.className).toContain("danger");
	act(() =>
		registration.updateToolbar(toolbar({ bold: {}, "delete-object": {} })),
	);
	expect(
		within(slot as HTMLElement).queryByRole("button", {
			name: "Object placement",
		}),
	).toBeNull();
	expect(tools.scrollLeft).toBe(48);
	act(() => registration.updateToolbar(toolbar({ bold: {} })));
	expect(mount.querySelector(".tool-toolbar__end")).toBeNull();
	expect(mount.querySelector(".tool-toolbar__content")).toBe(tools);
	expect(tools.scrollLeft).toBe(48);
	expect(host.root.activeElement).toBe(bold);
});
