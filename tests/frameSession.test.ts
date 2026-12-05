// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { FrameSession, targetOrigin } from "../src/engines/frameSession";

class Port {
	onmessage: ((event: { data: unknown }) => void) | null = null;
	postMessage = vi.fn();
	close = vi.fn();
	receive(data: unknown) {
		this.onmessage?.({ data });
	}
}
const channels: { port1: Port; port2: Port }[] = [];
afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
	channels.length = 0;
});
function open() {
	vi.stubGlobal(
		"MessageChannel",
		class {
			port1 = new Port();
			port2 = new Port();
			constructor() {
				channels.push(this);
			}
		},
	);
	const frame = document.createElement("iframe");
	document.body.append(frame);
	const action = vi.fn();
	const session = new FrameSession(
		frame,
		"https://localhost/engines/word.html",
		{ name: "test.docx", bytes: new ArrayBuffer(1), readOnly: false },
		action,
	);
	return { frame, action, session, port: channels.at(-1)!.port1 };
}
it("keeps replies, state, and actions isolated between document frames", async () => {
	const a = open(),
		b = open();
	a.port.receive({ id: 1 });
	b.port.receive({ id: 1 });
	await Promise.all([a.session.ready, b.session.ready]);
	const listener = vi.fn();
	a.session.subscribe(listener);
	a.port.receive({
		type: "state",
		state: { revision: 4, busy: false, readOnly: false, capabilities: {} },
	});
	expect(a.session.getState().revision).toBe(4);
	expect(b.session.getState().revision).toBe(0);
	expect(listener).toHaveBeenCalledOnce();
	const saving = a.session.serialize("current.docx", 4);
	await Promise.resolve();
	expect(a.port.postMessage).toHaveBeenLastCalledWith({
		id: 2,
		method: "serialize",
		args: ["current.docx", 4],
	});
	const result = { revision: 4, bytes: new ArrayBuffer(8) };
	a.port.receive({ id: 2, value: result });
	expect(await saving).toBe(result);
	a.port.receive({ type: "action", action: "save" });
	expect(a.action).toHaveBeenCalledWith("save");
	expect(b.action).not.toHaveBeenCalled();
	a.session.dispose();
	b.session.dispose();
	a.port.receive({ type: "action", action: "save" });
	expect(a.action).toHaveBeenCalledOnce();
});
it("rejects pending work and releases the frame on close, including during startup", async () => {
	const a = open();
	const startup = expect(a.session.ready).rejects.toThrow("closed");
	a.session.dispose();
	await startup;
	expect(a.frame.isConnected).toBe(false);
	expect(a.port.close).toHaveBeenCalledOnce();
	a.session.dispose();
	expect(a.port.close).toHaveBeenCalledOnce();
	const b = open();
	b.port.receive({ id: 1 });
	await b.session.ready;
	const saving = b.session.serialize("current.docx", 0);
	await Promise.resolve();
	const failed = expect(saving).rejects.toThrow("closed");
	b.session.dispose();
	await failed;
});
it("expires startup and operation requests without accepting late replies", async () => {
	vi.useFakeTimers();
	const a = open();
	const failed = expect(a.session.ready).rejects.toThrow("did not start");
	await vi.advanceTimersByTimeAsync(30000);
	await failed;
	a.session.dispose();
	const b = open();
	b.port.receive({ id: 1 });
	await b.session.ready;
	const selecting = b.session.captureSelection();
	const expired = expect(selecting).rejects.toThrow("timed out");
	await vi.advanceTimersByTimeAsync(30000);
	await expired;
	b.port.receive({ id: 2, value: { revision: 2 } });
	b.session.dispose();
});

it("isolates selection-menu events and clipboard replies and drops callbacks after disposal", async () => {
	const a = open(),
		b = open();
	a.port.receive({ id: 1 });
	b.port.receive({ id: 1 });
	await Promise.all([a.session.ready, b.session.ready]);
	const listener = vi.fn(),
		other = vi.fn();
	const off = a.session.subscribeSelectionMenu(listener);
	b.session.subscribeSelectionMenu(other);
	const request = {
		x: 12,
		y: 20,
		selection: {
			revision: 0,
			value: { selection: { type: "text", anchor: 1, head: 4 } },
		},
	};
	a.port.receive({ type: "selection-menu", request });
	expect(listener).toHaveBeenCalledWith(request);
	expect(other).not.toHaveBeenCalled();
	const copied = a.session.clipboard("copy", request.selection);
	await Promise.resolve();
	expect(a.port.postMessage).toHaveBeenLastCalledWith({
		id: 2,
		method: "clipboard",
		args: ["copy", request.selection, undefined],
	});
	a.port.receive({ id: 2, value: "text" });
	expect(await copied).toBe("text");
	off();
	a.port.receive({ type: "selection-menu", request });
	expect(listener).toHaveBeenCalledOnce();
	a.session.dispose();
	b.session.dispose();
	b.port.receive({ type: "selection-menu", request });
	expect(other).not.toHaveBeenCalled();
});

it("starts engines served from iOS custom-scheme plugin URLs", () => {
	expect(
		targetOrigin("acode://localhost/plugins/docs/dist/engines/slides.html"),
	).toBe("*");
	expect(
		targetOrigin(
			"https://localhost/__cdvfile_files-external__/engines/word.html",
		),
	).toBe("https://localhost");
});
