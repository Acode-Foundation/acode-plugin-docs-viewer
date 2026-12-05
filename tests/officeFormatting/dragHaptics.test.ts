// @vitest-environment jsdom
import { serve } from "../../src/engines/runtime/bridge";
import type { EditorSession } from "../../src/engines/types";
import type { ActionId } from "../../src/host/actions";

test("forwards drag activation through the private engine channel and stops after disposal", async () => {
	const executeAction = vi.fn();
	let onDragReady: (() => void) | undefined;
	const session = {
		ready: Promise.resolve(),
		subscribe: () => () => {},
		getState: () => ({
			revision: 0,
			capabilities: {},
			busy: false,
			readOnly: false,
		}),
		dispose: vi.fn(),
	} as unknown as EditorSession;
	const engine = {
		onmessage: null as ((event: { data: { method: string } }) => void) | null,
		postMessage: vi.fn((data: { type?: string; action?: ActionId }) => {
			if (data.type === "action" && data.action) executeAction(data.action);
		}),
		close: vi.fn(),
	};
	serve(async (input: { haptic?: () => void }) => {
		onDragReady = input.haptic;
		return session;
	});
	window.dispatchEvent(
		new MessageEvent("message", {
			source: window,
			origin: location.origin,
			data: {
				type: "acode-docs-init",
				id: 1,
				input: {
					name: "Slides.pptx",
					bytes: new ArrayBuffer(0),
					readOnly: false,
				},
			},
			ports: [engine as unknown as MessagePort],
		}),
	);
	await Promise.resolve();
	await Promise.resolve();
	expect(onDragReady).toEqual(expect.any(Function));
	expect(executeAction).not.toHaveBeenCalled();
	onDragReady?.();
	expect(engine.postMessage).toHaveBeenCalledWith({
		type: "action",
		action: "haptic",
	});
	expect(executeAction).toHaveBeenCalledExactlyOnceWith("haptic");
	const count = engine.postMessage.mock.calls.length;
	engine.onmessage?.({ data: { method: "dispose" } });
	onDragReady?.();
	expect(engine.postMessage).toHaveBeenCalledTimes(count);
	expect(session.dispose).toHaveBeenCalledTimes(1);
});
