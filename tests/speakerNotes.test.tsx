// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	within,
} from "@testing-library/react";
import { SpeakerNotes } from "../src/office/SpeakerNotes";
import { finishSlideComposition } from "../src/engines/runtime/slideComposition";
import type { EditorView } from "prosemirror-view";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

it("opens without focus or placeholder content and keeps an active editor intact on updates", () => {
	const activate = vi.fn(),
		close = vi.fn();
	const panel = (html = "", editing = false, index = 0) => (
		<SpeakerNotes
			open
			index={index}
			html={html}
			editable
			editing={editing}
			onClose={close}
			onActivate={activate}
		/>
	);
	const view = render(panel());
	const content = view.container.querySelector<HTMLElement>(
		".slide-notes-content",
	)!;
	expect(content.innerHTML).toBe("");
	expect(
		within(view.container).getByText("Tap to add speaker notes"),
	).toBeTruthy();
	expect(activate).not.toHaveBeenCalled();
	fireEvent.click(content, { clientX: 40, clientY: 80 });
	expect(activate).toHaveBeenCalledWith(content, { x: 40, y: 80 });
	// The engine owns its DOM while editing; React must not replace it on every keystroke.
	const editor = document.createElement("div");
	editor.contentEditable = "true";
	content.append(editor);
	view.rerender(panel("<p><strong>Typing</strong></p>", true));
	expect(content.firstChild).toBe(editor);
	fireEvent.click(
		within(view.container).getByRole("button", { name: "Close speaker notes" }),
	);
	expect(close).toHaveBeenCalledOnce();
	view.rerender(panel("<p><em>Next slide</em></p>", false, 1));
	expect(content.querySelector("em")?.textContent).toBe("Next slide");
	expect(
		within(view.container).getByRole("region", {
			name: "Speaker notes · Slide 2",
		}),
	).toBeTruthy();
});

it("waits for native composition completion and paint, and cancels cleanly on disposal", async () => {
	vi.useFakeTimers();
	const dom = document.createElement("div");
	dom.contentEditable = "true";
	document.body.append(dom);
	dom.focus();
	const view = { dom, composing: true } satisfies Pick<
		EditorView,
		"dom" | "composing"
	>;
	const controller = new AbortController(),
		completed = vi.fn();
	const pending = finishSlideComposition(view, controller.signal).then(
		completed,
	);
	await Promise.resolve();
	expect(completed).not.toHaveBeenCalled();
	// The final native input arrives after compositionend, before the editor is removed.
	fireEvent.compositionEnd(dom, { data: "文" });
	dom.textContent = "文";
	expect(completed).not.toHaveBeenCalled();
	await act(() => vi.advanceTimersByTimeAsync(40));
	await pending;
	expect(completed).toHaveBeenCalledWith(true);
	expect(dom.textContent).toBe("文");
	const abandoned = finishSlideComposition(view, controller.signal);
	controller.abort();
	expect(await abandoned).toBe(false);
	expect(vi.getTimerCount()).toBe(0);
	dom.remove();
});
