// @vitest-environment jsdom
import type { ToolbarEntry } from "../../src/host/types";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import OfficeToolbar from "../../src/components/DocumentToolbar";

const mockItems: Array<Partial<ToolbarEntry> & { id: string }> = [
	{ id: "bold", label: "Bold", icon: "bold", pressed: true },
	{ id: "format", label: "Font size: 12 pt", icon: "format", value: "12" },
	{ id: "text-highlight", label: "Text highlight", icon: "fill" },
	{
		id: "delete-object",
		label: "Delete image",
		icon: "trash",
		placement: "trailing",
		disabled: true,
	},
];
const mockHost = {
	input: { name: "Example.docx" },
	root: document,
	subscribeActions: () => () => undefined,
	getToolbar: vi.fn(() => mockItems),

	executeAction: vi.fn(),
	isActive: () => true,
};

vi.mock("../../src/host/WorkspaceContext", () => ({ useHost: () => mockHost }));

beforeAll(() => {
	Object.defineProperty(globalThis, "ResizeObserver", {
		configurable: true,
		value: class ResizeObserverMock {
			observe() {}
			disconnect() {}
		},
	});
	Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
	mockHost.executeAction.mockClear();
	mockHost.input.name = "Example.docx";
	mockHost.getToolbar.mockReturnValue(mockItems);
});

test("keeps tools icon-only with accessible names and help titles", () => {
	render(<OfficeToolbar />);
	for (const item of mockItems) {
		if (item.disabled) continue;
		const label = item.id === "format" ? "Font size" : String(item.label);
		const button = screen.getByRole("button", { name: label });
		expect(within(button).queryByText(label)).toBeNull();
	}
	expect(screen.queryByRole("status")).toBeNull();
	expect(
		within(screen.getByRole("button", { name: "Font size" })).getByText("12"),
	).toBeTruthy();
	expect(
		screen.getByRole("button", { name: "Font size" }).getAttribute("title"),
	).toBe("Font size: Choose the text size. Current: 12.");
	expect(
		screen
			.getByRole("button", { name: "Text highlight" })
			.getAttribute("title"),
	).toBe("Text highlight: Choose a highlight color behind the selected text.");
	expect(screen.queryByRole("button", { name: "Delete image" })).toBeNull();
});

test("shows temporary help on use while preserving actions, selection, and keyboard navigation", () => {
	vi.useFakeTimers();
	render(<OfficeToolbar />);
	const bold = screen.getByRole("button", { name: "Bold" });
	const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
	fireEvent(bold, down);
	expect(down.defaultPrevented).toBe(true);
	fireEvent.click(bold);
	expect(mockHost.executeAction).toHaveBeenCalledWith("bold");
	expect(screen.getByRole("status").textContent).toContain(
		"Bold: Make the selected text bold.",
	);
	expect(bold.getAttribute("aria-pressed")).toBe("true");
	act(() => bold.focus());
	fireEvent.keyDown(bold, { key: "ArrowRight" });
	const fontSize = screen.getByRole("button", { name: "Font size" });
	expect((fontSize.getRootNode() as Document).activeElement).toBe(fontSize);
	act(() => vi.advanceTimersByTime(2600));
	expect(screen.queryByRole("status")).toBeNull();
	vi.useRealTimers();
});

test("keeps slide management out of the toolbar and shows selected-object actions", () => {
	mockHost.input.name = "Example.pptx";
	mockHost.getToolbar.mockReturnValue([
		...mockItems.map((item) => ({ ...item, disabled: false })),
		{ id: "add-slide", icon: "file-plus", label: "Add slide" },
		{ id: "duplicate-slide", icon: "duplicate", label: "Duplicate slide" },
		{ id: "move-slide", icon: "pages", label: "Organize slides" },
	]);
	render(<OfficeToolbar />);
	expect(screen.queryByRole("button", { name: "Add slide" })).toBeNull();
	expect(screen.queryByRole("button", { name: "Duplicate slide" })).toBeNull();
	expect(screen.queryByRole("button", { name: "Organize slides" })).toBeNull();
	expect(
		(screen.getByRole("button", { name: "Delete image" }) as HTMLButtonElement)
			.disabled,
	).toBe(false);
});
