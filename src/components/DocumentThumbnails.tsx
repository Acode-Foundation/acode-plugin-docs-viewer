import "./DocumentThumbnails.scss";
import { DragDropProvider, type DragEndEvent } from "@dnd-kit/react";
import { isSortableOperation, useSortable } from "@dnd-kit/react/sortable";
import { type ReactNode, useEffect, useRef } from "react";
import dragSensors from "../lib/dragSensors";
import ToolIconButton from "./ToolIconButton";

export interface DocumentThumbnailItem {
	id: string;
	label: string;
	preview: ReactNode;
}

interface DocumentThumbnailsProps {
	items: DocumentThumbnailItem[];
	selected: string;
	label: string;
	vertical?: boolean;
	disabled?: boolean;
	addLabel?: string;
	onSelect: (id: string) => void;
	onAdd?: () => void;
	onDuplicate?: () => void;
	onDelete?: () => void;
	onReorder?: (ids: string[]) => void;
	onDragReady?: () => void;
}

export default function DocumentThumbnails({
	items,
	selected,
	label,
	vertical,
	disabled = false,
	addLabel = "Add page",
	onSelect,
	onAdd,
	onDuplicate,
	onDelete,
	onReorder,
	onDragReady,
}: DocumentThumbnailsProps) {
	const dragged = useRef(false);
	const selectedButton = useRef<HTMLButtonElement | null>(null);
	useEffect(() => {
		if (!selected) return;
		selectedButton.current?.scrollIntoView?.({
			block: "nearest",
			inline: "nearest",
		});
	}, [selected]);
	return (
		<DragDropProvider
			sensors={dragSensors}
			onDragStart={() => {
				if (disabled || !onReorder) return;
				dragged.current = true;
				onDragReady?.();
			}}
			onDragEnd={finishDrag}
		>
			<section
				className="document-thumbnails"
				data-vertical={vertical || undefined}
				data-actions={Boolean(onDuplicate || onDelete) || undefined}
				aria-label={label}
				onPointerDownCapture={() => {
					dragged.current = false;
				}}
				onKeyDownCapture={(event) => {
					if (event.key === "Enter" || event.key === "Tab")
						dragged.current = false;
				}}
				onContextMenu={(event) => event.preventDefault()}
			>
				{items.map((item, index) => (
					<DocumentThumbnail
						key={item.id}
						item={item}
						index={index}
						selected={item.id === selected}
						disabled={disabled}
						draggable={Boolean(onReorder)}
						selectedButton={selectedButton}
						onSelect={() => {
							if (!dragged.current) onSelect(item.id);
						}}
					>
						{item.id === selected && (onDuplicate || onDelete) ? (
							<div className="document-thumbnails__actions">
								{onDuplicate ? (
									<ToolIconButton
										icon="duplicate"
										iconSize={16}
										label={`Duplicate ${item.label.toLowerCase()}`}
										disabled={disabled}
										onClick={onDuplicate}
									/>
								) : null}
								{onDelete ? (
									<ToolIconButton
										icon="trash"
										iconSize={16}
										tone="danger"
										label={`Delete ${item.label.toLowerCase()}`}
										disabled={disabled || items.length <= 1}
										onClick={onDelete}
									/>
								) : null}
							</div>
						) : null}
					</DocumentThumbnail>
				))}
				{onAdd ? (
					<button
						type="button"
						className="document-thumbnails__add"
						disabled={disabled}
						onClick={onAdd}
					>
						<span aria-hidden="true">+</span>
						{addLabel}
					</button>
				) : null}
			</section>
		</DragDropProvider>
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
		if (!source || source.index === source.initialIndex) return;
		const ids = items.map((item) => item.id);
		const from = ids.indexOf(String(source.id));
		if (from < 0 || source.index < 0 || source.index >= ids.length) return;
		const [id] = ids.splice(from, 1);
		ids.splice(source.index, 0, id);
		onReorder?.(ids);
	}
}

function DocumentThumbnail({
	item,
	index,
	selected,
	disabled,
	draggable,
	selectedButton,
	onSelect,
	children,
}: {
	item: DocumentThumbnailItem;
	index: number;
	selected: boolean;
	disabled: boolean;
	draggable: boolean;
	selectedButton: { current: HTMLButtonElement | null };
	onSelect: () => void;
	children: ReactNode;
}) {
	const { ref, handleRef, isDragging } = useSortable({
		id: item.id,
		index,
		disabled: disabled || !draggable,
		transition: { idle: true },
	});
	return (
		<article
			ref={ref}
			className="document-thumbnails__item"
			data-selected={selected || undefined}
			data-dragging={isDragging || undefined}
		>
			<button
				ref={(element) => {
					handleRef(element);
					if (selected) selectedButton.current = element;
				}}
				type="button"
				className="document-thumbnails__select"
				aria-label={item.label}
				aria-current={selected ? "page" : undefined}
				disabled={disabled}
				onClick={onSelect}
			>
				<div className="document-thumbnails__preview">{item.preview}</div>
				<span>{item.label}</span>
			</button>
			{children}
		</article>
	);
}
