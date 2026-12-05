// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	within,
} from "@testing-library/react";
import {
	SlideOrganizer,
	openSlideOrganizer,
} from "../src/office/SlideOrganizer";
import type { SlideDeck } from "../src/office/slideDeck";
import type { WorkspaceHost } from "../src/host/types";
vi.hoisted(() => {
	globalThis.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	};
});
vi.mock("../src/office/SlideScene", () => ({ SlideScene: () => <div /> }));
beforeEach(() => {
	Document.prototype.getAnimations = () => [];
	HTMLElement.prototype.getAnimations = () => [];
});
afterEach(cleanup);
const deck = {
	size: { width: 960, height: 540 },
	slides: [{ elements: [] }, { elements: [] }, { elements: [] }],
} as unknown as SlideDeck;
it("keeps ordering local, disables unchanged Apply, and preserves the selected slide while moving", () => {
	const apply = vi.fn(),
		cancel = vi.fn();
	const view = render(
		<SlideOrganizer
			deck={deck}
			ids={["a", "b", "c"]}
			current="b"
			apply={apply}
			cancel={cancel}
		/>,
	);
	const ui = within(view.container),
		submit = ui.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
	expect(submit.disabled).toBe(true);
	fireEvent.click(ui.getByRole("button", { name: "Move earlier" }));
	expect(apply).not.toHaveBeenCalled();
	expect(submit.disabled).toBe(false);
	expect(
		ui
			.getByRole("button", { name: "Select slide 1" })
			.getAttribute("aria-pressed"),
	).toBe("true");
	fireEvent.click(submit);
	expect(apply).toHaveBeenCalledWith(["b", "a", "c"]);
	fireEvent.click(ui.getByRole("button", { name: "Cancel" }));
	expect(cancel).toHaveBeenCalledOnce();
});
it("resolves cancellation on page close and rejects an Apply after the owning revision changes", async () => {
	const outer = document.createElement("div"),
		root = outer.attachShadow({ mode: "open" });
	document.body.append(outer);
	let cleanupPage = () => {},
		close = () => cleanupPage();
	const host = {
		openPage: (_title: string, mount: any) => {
			cleanupPage = mount(root, close);
			return close;
		},
	} as WorkspaceHost;
	let result!: Promise<string[] | null>;
	await act(() => {
		result = openSlideOrganizer(host, deck, ["a", "b", "c"], "a", () => false);
	});
	await act(() =>
		fireEvent.click(
			within(root as unknown as HTMLElement).getByRole("button", {
				name: "Move later",
			}),
		),
	);
	await act(() =>
		fireEvent.click(
			within(root as unknown as HTMLElement).getByRole("button", {
				name: "Apply",
			}),
		),
	);
	expect(await result).toBeNull();
	await act(() => {
		result = openSlideOrganizer(host, deck, ["a", "b", "c"], "a", () => true);
	});
	await act(close);
	expect(await result).toBeNull();
	outer.remove();
});
