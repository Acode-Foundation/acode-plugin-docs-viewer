// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import type { EditorView } from "prosemirror-view";
import { installAndroidEnter } from "../src/engines/runtime/androidEnter";

it("routes Android Enter through the engine keymap without intercepting composition, protected input or other keys", () => {
	const dom = document.createElement("div");
	document.body.append(dom);
	let editable = true;
	const handler = vi.fn(() => true);
	const view = {
		dom,
		composing: false,
		someProp: vi.fn((_name, run) => run(handler)),
	} as unknown as EditorView;
	const cleanup = installAndroidEnter(
		document,
		() => view,
		() => editable,
	);
	const key = (options: KeyboardEventInit = {}) => {
		const e = new KeyboardEvent("keydown", {
			key: "Enter",
			bubbles: true,
			cancelable: true,
			...options,
		});
		dom.dispatchEvent(e);
		return e;
	};
	expect(key().defaultPrevented).toBe(true);
	expect(handler).toHaveBeenCalledWith(
		view,
		expect.objectContaining({ key: "Enter" }),
	);
	expect(key({ shiftKey: true }).defaultPrevented).toBe(true);
	expect(key({ isComposing: true }).defaultPrevented).toBe(false);
	expect(key({ key: "a" }).defaultPrevented).toBe(false);
	editable = false;
	expect(key().defaultPrevented).toBe(false);
	expect(handler).toHaveBeenCalledTimes(2);
	editable = true;
	handler.mockReturnValue(false);
	expect(key().defaultPrevented).toBe(false);
	cleanup();
	handler.mockClear();
	key();
	expect(handler).not.toHaveBeenCalled();
	dom.remove();
});
