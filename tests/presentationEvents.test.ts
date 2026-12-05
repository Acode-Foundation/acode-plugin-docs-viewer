// @vitest-environment jsdom
import {
	registerPresentation,
	createDocumentPage,
} from "../src/host/presentation";
import type { EditorTab, EditorManager } from "../src/host/types";
it("uses existing per-tab run events and cleans up without altering other tabs", async () => {
	const emitter = new EventTarget(),
		tab = {
			on: emitter.addEventListener.bind(emitter),
			off: emitter.removeEventListener.bind(emitter),
			writeCanRun: vi.fn((callback) => callback()),
		} as unknown as EditorTab;
	const manager = {
			activeFile: tab,
			emit: vi.fn(),
		} as unknown as EditorManager,
		run = vi.fn(),
		error = vi.fn();
	const dispose = registerPresentation(tab, manager, run, error),
		eligibility = new Event("canrun", { cancelable: true });
	emitter.dispatchEvent(eligibility);
	expect(eligibility.defaultPrevented).toBe(true);
	expect(tab.writeCanRun).toHaveReturnedWith(true);
	emitter.dispatchEvent(new Event("run", { cancelable: true }));
	emitter.dispatchEvent(new Event("run", { cancelable: true }));
	await Promise.resolve();
	expect(run).toHaveBeenCalledOnce();
	manager.activeFile = {} as EditorTab;
	emitter.dispatchEvent(new Event("run", { cancelable: true }));
	await Promise.resolve();
	expect(run).toHaveBeenCalledOnce();
	manager.activeFile = tab;
	emitter.dispatchEvent(new Event("run", { cancelable: true }));
	dispose();
	dispose();
	await Promise.resolve();
	expect(run).toHaveBeenCalledOnce();
	expect(manager.emit).toHaveBeenCalledTimes(2);
	const unhandled = new Event("canrun", { cancelable: true });
	emitter.dispatchEvent(unhandled);
	expect(unhandled.defaultPrevented).toBe(false);
});
it("uses the host page lifecycle and disposes the isolated player once", () => {
	const page = Object.assign(document.createElement("section"), {
		body: document.createElement("main"),
		onhide: vi.fn(),
		settitle: vi.fn(),
		show: vi.fn(() => document.body.append(page)),
		hide() {
			page.onhide?.();
			page.remove();
		},
	});
	page.append(page.body);
	const originalHide = page.onhide,
		cleanup = vi.fn(),
		mount = vi.fn((_root: ShadowRoot, _close: () => void) => cleanup);
	const close = createDocumentPage(
		page,
		"Slides",
		"https://docs.test/styles.css",
		mount,
	);
	expect(page.isConnected).toBe(true);
	expect(page.show).toHaveBeenCalledOnce();
	expect(mount.mock.calls[0][0]).toBeInstanceOf(ShadowRoot);
	page.hide();
	close();
	expect(cleanup).toHaveBeenCalledOnce();
	expect(originalHide).toHaveBeenCalledOnce();
	expect(page.onhide).toBe(originalHide);
});
