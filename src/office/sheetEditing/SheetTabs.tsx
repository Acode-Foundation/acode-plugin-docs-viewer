import { DragDropProvider, type DragEndEvent } from "@dnd-kit/react";
import { isSortableOperation, useSortable } from "@dnd-kit/react/sortable";
import { useRef } from "react";
import Icon from "../../components/Icon";
import dragSensors from "../../lib/dragSensors";
import type { SheetDefinition } from "./sheetCollection";

interface SheetTabsProps {
	sheets: SheetDefinition[];
	selected: string;
	disabled: boolean;
	onDragReady?: () => void;
	onSelect: (id: string) => void;
	onMove: (id: string, index: number) => void;
	onRename: () => void;
	onAdd: () => void;
}

export default function SheetTabs({
	sheets,
	selected,
	disabled,
	onSelect,
	onDragReady,
	onMove,
	onRename,
	onAdd,
}: SheetTabsProps) {
	const dragged = useRef(false);
	return (
		<div className="sheet-tabbar">
			<DragDropProvider
				sensors={dragSensors}
				onDragStart={() => {
					dragged.current = true;
					onDragReady?.();
				}}
				onDragEnd={finishDrag}
			>
				<div
					className="sheet-tabs"
					role="tablist"
					aria-label="Worksheets"
					onPointerDownCapture={() => {
						dragged.current = false;
					}}
					onKeyDownCapture={() => {
						dragged.current = false;
					}}
				>
					{sheets.map((sheet, index) => (
						<SheetTab
							key={sheet.id}
							sheet={sheet}
							index={index}
							selected={sheet.id === selected}
							disabled={disabled}
							onSelect={() => {
								if (!dragged.current) onSelect(sheet.id);
							}}
						/>
					))}
				</div>
			</DragDropProvider>
			<span className="sheet-tabbar__separator" aria-hidden="true" />
			<button
				type="button"
				className="sheet-tabbar__action"
				aria-label="Rename sheet"
				title="Rename sheet"
				disabled={disabled || !sheets.length}
				onClick={onRename}
			>
				<Icon name="edit" size={16} />
			</button>
			<button
				type="button"
				className="sheet-tabbar__action"
				aria-label="Add sheet"
				title="Add sheet"
				disabled={disabled || sheets.length >= 256}
				onClick={onAdd}
			>
				<Icon name="plus" size={18} />
			</button>
		</div>
	);

	function finishDrag(event: DragEndEvent) {
		if (
			disabled ||
			event.canceled ||
			!event.operation.target ||
			!isSortableOperation(event.operation)
		)
			return;
		const source = event.operation.source;
		if (
			source &&
			source.index !== source.initialIndex &&
			typeof source.id === "string"
		)
			onMove(source.id, source.index);
	}
}

function SheetTab({
	sheet,
	index,
	selected,
	disabled,
	onSelect,
}: {
	sheet: SheetDefinition;
	index: number;
	selected: boolean;
	disabled: boolean;
	onSelect: () => void;
}) {
	const { ref, handleRef, isDragging } = useSortable({
		id: sheet.id,
		index,
		disabled,
		transition: { idle: true },
	});
	return (
		<div
			ref={ref}
			role="presentation"
			className="sheet-tab"
			data-dragging={isDragging}
		>
			<button
				ref={handleRef}
				type="button"
				role="tab"
				aria-selected={selected}
				onClick={onSelect}
			>
				{sheet.name}
			</button>
		</div>
	);
}
