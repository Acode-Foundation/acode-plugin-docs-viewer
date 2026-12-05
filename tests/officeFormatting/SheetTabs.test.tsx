// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import SheetTabs from "../../src/office/sheetEditing/SheetTabs";
import { moveSheet } from "../../src/office/sheetEditing/sheetCollection";

let mockDragStart: () => void;
let mockDragEnd: (event: unknown) => void;
const mockSortable = vi.fn();

vi.mock("@dnd-kit/react", () => ({
	DragDropProvider: ({
		children,
		onDragStart,
		onDragEnd,
	}: {
		children: ReactNode;
		onDragStart: () => void;
		onDragEnd: (event: unknown) => void;
	}) => {
		mockDragStart = onDragStart;
		mockDragEnd = onDragEnd;
		return children;
	},
}));
vi.mock("@dnd-kit/react/sortable", () => ({
	isSortableOperation: (operation: { source?: { index: number } }) =>
		typeof operation.source?.index === "number",
	useSortable: (options: unknown) => {
		mockSortable(options);
		return { ref: vi.fn(), handleRef: vi.fn(), isDragging: false };
	},
}));
vi.mock("@dnd-kit/dom", () => ({
	KeyboardSensor: class KeyboardSensor {},
	PointerActivationConstraints: {
		Delay: class Delay {},
		Distance: class Distance {},
	},
	PointerSensor: { configure: () => ({}) },
}));

const sheets = [
	{ id: "a", name: "Revenue" },
	{ id: "b", name: "Costs" },
	{ id: "c", name: "Summary" },
];

beforeEach(() => {
	mockSortable.mockClear();
});

test("commits drag order in both directions without changing the active sheet", () => {
	render(<TabsFixture />);
	act(() => {
		mockDragEnd(drop("a", 0, 2));
	});
	expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
		"Costs",
		"Summary",
		"Revenue",
	]);
	expect(
		screen.getByRole("tab", { name: "Costs" }).getAttribute("aria-selected"),
	).toBe("true");
	act(() => {
		mockDragEnd(drop("a", 2, 0));
	});
	expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
		"Revenue",
		"Costs",
		"Summary",
	]);
});

test("ignores canceled and unchanged drops and prevents a drag from also selecting a tab", async () => {
	const onMove = vi.fn();
	const onSelect = vi.fn();
	render(
		<SheetTabs
			sheets={sheets}
			selected="b"
			disabled={false}
			onMove={onMove}
			onSelect={onSelect}
			onRename={vi.fn()}
			onAdd={vi.fn()}
		/>,
	);
	act(() => {
		mockDragEnd(drop("a", 0, 2, true));
		mockDragEnd(drop("a", 0, 0));
		mockDragEnd({
			...drop("a", 0, 2),
			operation: { source: null, target: null },
		});
		mockDragStart();
	});
	fireEvent.click(screen.getByRole("tab", { name: "Revenue" }));
	expect(onMove).not.toHaveBeenCalled();
	expect(onSelect).not.toHaveBeenCalled();
	await userEvent.click(screen.getByRole("tab", { name: "Revenue" }));
	expect(onSelect).toHaveBeenCalledWith("a");
});

test("signals drag readiness only when the drag activates", async () => {
	const onDragReady = vi.fn();
	render(
		<SheetTabs
			sheets={sheets}
			selected="a"
			disabled={false}
			onSelect={vi.fn()}
			onMove={vi.fn()}
			onRename={vi.fn()}
			onAdd={vi.fn()}
			onDragReady={onDragReady}
		/>,
	);
	await userEvent.click(screen.getByRole("tab", { name: "Revenue" }));
	expect(onDragReady).not.toHaveBeenCalled();
	act(() => {
		mockDragStart();
	});
	expect(onDragReady).toHaveBeenCalledTimes(1);
	act(() => {
		mockDragEnd(drop("a", 0, 2));
	});
	expect(onDragReady).toHaveBeenCalledTimes(1);
});

test("places Rename before Add and keeps read-only tabs selectable without allowing structural edits", async () => {
	const onRename = vi.fn();
	const onAdd = vi.fn();
	const onMove = vi.fn();
	const onSelect = vi.fn();
	const props = { sheets, selected: "a", onMove, onSelect, onRename, onAdd };
	const { rerender } = render(<SheetTabs {...props} disabled={false} />);
	expect(
		screen
			.getAllByRole("button")
			.map((button) => button.getAttribute("aria-label")),
	).toEqual(["Rename sheet", "Add sheet"]);
	await userEvent.click(screen.getByRole("button", { name: "Rename sheet" }));
	await userEvent.click(screen.getByRole("button", { name: "Add sheet" }));
	expect(onRename).toHaveBeenCalledTimes(1);
	expect(onAdd).toHaveBeenCalledTimes(1);
	rerender(<SheetTabs {...props} disabled />);
	expect(
		(screen.getByRole("button", { name: "Rename sheet" }) as HTMLButtonElement)
			.disabled,
	).toBe(true);
	expect(
		(screen.getByRole("button", { name: "Add sheet" }) as HTMLButtonElement)
			.disabled,
	).toBe(true);
	expect(mockSortable).toHaveBeenLastCalledWith(
		expect.objectContaining({ disabled: true }),
	);
	act(() => {
		mockDragEnd(drop("a", 0, 2));
	});
	expect(onMove).not.toHaveBeenCalled();
	await userEvent.click(screen.getByRole("tab", { name: "Costs" }));
	expect(onSelect).toHaveBeenCalledWith("b");
});

function TabsFixture() {
	const [order, setOrder] = useState(sheets);
	return (
		<SheetTabs
			sheets={order}
			selected="b"
			disabled={false}
			onSelect={vi.fn()}
			onRename={vi.fn()}
			onAdd={vi.fn()}
			onMove={(id, index) =>
				setOrder((current) => moveSheet(current, id, index))
			}
		/>
	);
}

function drop(
	id: string,
	initialIndex: number,
	index: number,
	canceled = false,
) {
	return {
		canceled,
		operation: { source: { id, initialIndex, index }, target: { id } },
	};
}
