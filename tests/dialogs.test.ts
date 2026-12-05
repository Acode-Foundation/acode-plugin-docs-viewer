// @vitest-environment jsdom
import { createDialogs } from "../src/host/dialogs";
import type { Acode } from "../src/host/types";
it("settles native Back cancellation and removes observers on unload", async () => {
	let element: HTMLFormElement;
	const prompt = vi.fn(() => {
		element = document.createElement("form");
		element.className = "prompt";
		document.body.append(element);
		return new Promise(() => {});
	});
	const api = { require: () => prompt } as unknown as Acode;
	const { dialogs, dispose } = createDialogs(
		api,
		"file:///assets/",
		() => true,
	);
	const answer = dialogs.prompt("Text");
	await Promise.resolve();
	expect(dialogs.busy).toBe(true);
	element!.remove();
	expect(await answer).toBeNull();
	expect(dialogs.busy).toBe(false);
	const second = dialogs.prompt("Text");
	dispose();
	expect(await second).toBeNull();
	expect(dialogs.busy).toBe(false);
	document.body.replaceChildren();
});
it("cancels native selections without treating dismissal as an error", async () => {
	const api = {
		require:
			() =>
			(_title: string, _items: unknown, options: { onCancel(): void }) => {
				options.onCancel();
				return new Promise(() => {});
			},
	} as unknown as Acode;
	const { dialogs, dispose } = createDialogs(api, "", () => true);
	expect(
		await dialogs.select("Choose", [{ value: "a", text: "A" }]),
	).toBeNull();
	expect(dialogs.busy).toBe(false);
	dispose();
});
it("adapts native field labels and retains only deliberate formatting changes", async () => {
	const multiPrompt = vi.fn(async (_title, inputs) => {
		expect(inputs[0]).toMatchObject({
			id: "bold",
			placeholder: "Bold",
			type: "checkbox",
		});
		expect(inputs[1][0]).toBe("Font size");
		expect(inputs[1][1]).toMatchObject({
			id: "size",
			placeholder: "Font size",
		});
		inputs[0].onchange(); // User explicitly unticks a mixed-format checkbox.
		return { bold: false, size: "18", italic: true };
	});
	const api = { require: () => multiPrompt } as unknown as Acode;
	const { dialogs, dispose } = createDialogs(api, "", () => true);
	expect(
		await dialogs.fields(
			"Format",
			[
				{ id: "bold", name: "Bold", type: "checkbox", value: false },
				{ id: "size", name: "Font size", type: "number", value: 12 },
				{ id: "italic", name: "Italic", type: "checkbox", value: true },
			],
			{ changedOnly: true },
		),
	).toEqual({ bold: false, size: "18" });
	expect(dialogs.busy).toBe(false);
	dispose();
});
it("resolves native menu actions after onhide, and cancels menus on cleanup", async () => {
	let options: any;
	const menu = document.createElement("div") as unknown as HTMLElement & {
		show(): void;
		hide(): void;
	};
	menu.show = () => document.body.append(menu);
	menu.hide = () => {
		menu.remove();
		options.onhide();
	};
	const { dialogs, dispose } = createDialogs(
		{
			require: () => (value: unknown) => {
				options = value;
				return menu;
			},
		} as unknown as Acode,
		"",
		() => true,
	);
	const answer = dialogs.menu([{ text: "Copy", value: "copy" }], 10, 20);
	expect(dialogs.busy).toBe(true);
	menu.hide();
	options.onselect("copy");
	expect(await answer).toBe("copy");
	const cancelled = dialogs.menu([{ text: "Copy", value: "copy" }], 10, 20);
	dispose();
	expect(await cancelled).toBeNull();
	expect(menu.isConnected).toBe(false);
});

it("clears dialog availability when the native menu cannot open", async () => {
	const f = createDialogs(
		{
			require: () => () => {
				throw Error("Menu failed");
			},
		} as unknown as Acode,
		"",
		() => true,
	);
	await expect(
		f.dialogs.menu([{ text: "Copy", value: "copy" }], 0, 0),
	).rejects.toThrow("Menu failed");
	expect(f.dialogs.busy).toBe(false);
	f.dispose();
});

it("rejects a native dialog result even when its tab was switched away and back", async () => {
	let version = 0;
	let finish!: (value: string) => void;
	const api = {
		require: () => () =>
			new Promise<string>((resolve) => {
				finish = resolve;
			}),
	} as unknown as Acode;
	const native = createDialogs(
		api,
		"",
		() => true,
		() => version,
	);
	const answer = native.dialogs.prompt("Text size", "12", "number");
	version += 2;
	finish("18");
	expect(await answer).toBeNull();
	expect(native.dialogs.busy).toBe(false);
	native.dispose();
});
