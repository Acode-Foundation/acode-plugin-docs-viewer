// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	within,
} from "@testing-library/react";
import DocumentToolbar from "../src/components/DocumentToolbar";
import SlidePreview, { SlidePlayer } from "../src/office/SlidePreview";
import { WorkspaceContext } from "../src/host/WorkspaceContext";
import { createActionRegistry } from "../src/host/actionRegistry";
import type { WorkspaceHost } from "../src/host/types";
import type { SlideDeck } from "../src/office/slideDeck";
const deck: SlideDeck = {
	size: { width: 960, height: 540 },
	slides: [0, 1, 2].map((i) => ({
		layoutElements: [],
		elements: [],
		note: i === 2 ? "" : `Notes ${i + 1}`,
		fill: { type: "color", value: "#fff" },
	})),
} as SlideDeck;
vi.mock("../src/office/slideDeck", () => ({ readSlideDeck: async () => deck }));
vi.mock("../src/office/SlideScene", () => ({
	SlideScene: () => <div data-scene />,
}));
beforeEach(() => {
	HTMLElement.prototype.scrollIntoView = vi.fn();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});
it("shows one slide, toolbar-owned notes and current-slide Play without changing commands on navigation", async () => {
	const registry = createActionRegistry(),
		removeRun = vi.fn();
	let play: () => void = () => {};
	const host = {
		...registry,
		input: { name: "Slides.pptx" },
		isActive: () => true,
		dialogs: { error: vi.fn() },
		registerRun: vi.fn((run) => {
			play = run;
			return removeRun;
		}),
		openPage: vi.fn(() => () => {}),
		executeAction: async (id: keyof typeof registry.actions) =>
			registry.actions[id]?.(),
	} as unknown as WorkspaceHost;
	const bytes = new ArrayBuffer(0);
	const content = (active = true) => (
		<WorkspaceContext value={host}>
			<DocumentToolbar />
			<SlidePreview bytes={bytes} active={active} />
		</WorkspaceContext>
	);
	const view = render(content());
	await within(view.container).findByRole("region", { name: "Slide 1" });
	expect(within(view.container).getAllByRole("region")).toHaveLength(1);
	expect(view.container.querySelector(".slide-notes")).toBeNull();
	const notes = within(view.container).getByRole("button", {
		name: "Speaker notes",
	});
	expect(notes.getAttribute("aria-expanded")).toBe("false");
	expect(notes.querySelector("svg.lucide-sticky-note")).toBeTruthy();
	await act(() => fireEvent.click(notes));
	expect(notes.getAttribute("aria-expanded")).toBe("true");
	expect(notes.getAttribute("aria-pressed")).toBe("true");
	expect(
		within(view.container).getByRole("region", {
			name: "Speaker notes · Slide 1",
		}).textContent,
	).toContain("Notes 1");
	fireEvent.click(within(view.container).getByRole("tab", { name: "Slide 2" }));
	expect(
		within(view.container).getByRole("region", { name: "Slide 2" }),
	).toBeTruthy();
	expect(
		within(view.container).getByRole("region", {
			name: "Speaker notes · Slide 2",
		}).textContent,
	).toContain("Notes 2");
	expect(notes.getAttribute("aria-expanded")).toBe("true");
	await act(() => host.executeAction("next"));
	expect(
		within(view.container).getByRole("region", { name: "Slide 3" }),
	).toBeTruthy();
	expect(
		within(view.container).getByRole("region", {
			name: "Speaker notes · Slide 3",
		}).textContent,
	).toContain("No speaker notes");
	await act(() =>
		fireEvent.click(
			within(view.container).getByRole("button", {
				name: "Close speaker notes",
			}),
		),
	);
	expect(view.container.querySelector(".slide-notes")).toBeNull();
	expect(notes.getAttribute("aria-expanded")).toBe("false");
	expect(document.querySelector("[contenteditable=true]")).toBeNull();
	play();
	expect(host.openPage).toHaveBeenCalledOnce();
	expect(host.registerRun).toHaveBeenCalledOnce();
	view.rerender(content(false));
	expect(removeRun).toHaveBeenCalledOnce();
	expect(registry.actions.next).toBeUndefined();
});
it("keeps notes out of playback and bounds keyboard and swipe navigation", () => {
	const close = vi.fn(),
		view = render(<SlidePlayer deck={deck} start={1} close={close} />);
	expect(view.container.textContent).not.toContain("Notes");
	expect(within(view.container).getByRole("status").textContent).toBe("2 / 3");
	fireEvent.keyDown(view.container.firstChild!, { key: "End" });
	expect(
		(
			within(view.container).getByRole("button", {
				name: "Next slide",
			}) as HTMLButtonElement
		).disabled,
	).toBe(true);
	fireEvent.keyDown(view.container.firstChild!, { key: "Home" });
	expect(
		(
			within(view.container).getByRole("button", {
				name: "Previous slide",
			}) as HTMLButtonElement
		).disabled,
	).toBe(true);
	const stage = view.container.querySelector(".document-player__stage")!;
	fireEvent.touchStart(stage, { touches: [{ clientX: 240, clientY: 100 }] });
	fireEvent.touchEnd(stage, {
		changedTouches: [{ clientX: 100, clientY: 105 }],
	});
	expect(within(view.container).getByRole("status").textContent).toBe("2 / 3");
	fireEvent.keyDown(view.container.firstChild!, { key: "Escape" });
	expect(close).toHaveBeenCalledOnce();
});

it("requests real fullscreen on open, falls back to the page, and keeps focused controls visible while idle", async () => {
	vi.useFakeTimers();
	const request = vi.fn(async () => {
		throw Error("denied");
	});
	Object.defineProperty(HTMLElement.prototype, "requestFullscreen", {
		configurable: true,
		value: request,
	});
	try {
		const view = render(<SlidePlayer deck={deck} start={0} close={() => {}} />);
		const ui = within(view.container),
			controls = view.container.querySelector(".document-player__controls")!;
		expect(request).toHaveBeenCalledWith({ navigationUI: "hide" });
		await act(async () => {});
		act(() => vi.advanceTimersByTime(3000));
		expect(controls.hasAttribute("data-visible")).toBe(false);
		fireEvent.pointerDown(view.container.firstChild!);
		expect(controls.hasAttribute("data-visible")).toBe(true);
		await act(() =>
			fireEvent.click(ui.getByRole("button", { name: "Fullscreen" })),
		);
		expect(request).toHaveBeenCalledTimes(2);
		act(() => ui.getByRole("button", { name: "Next slide" }).focus());
		act(() => vi.advanceTimersByTime(4000));
		expect(controls.hasAttribute("data-visible")).toBe(true);
		view.unmount();
		// jsdom runs focus fixup for the removed focused button on a one-frame interval.
		vi.advanceTimersByTime(17);
		expect(vi.getTimerCount()).toBe(0);
	} finally {
		delete (HTMLElement.prototype as any).requestFullscreen;
		vi.useRealTimers();
	}
});
