import { useState } from "react";
import { createRoot } from "react-dom/client";
import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import {
	AutoScroller,
	Feedback,
	KeyboardSensor,
	PointerSensor,
	PointerActivationConstraints,
} from "@dnd-kit/dom";
import type { WorkspaceHost } from "../host/types";
import type { SlideDeck } from "./slideDeck";
import { ThumbnailScene } from "./SlidePreview";
import Icon from "../components/Icon";
import ToolIconButton from "../components/ToolIconButton";

export function openSlideOrganizer(
	host: WorkspaceHost,
	deck: SlideDeck,
	ids: string[],
	current: string,
	valid: () => boolean,
) {
	if (!host.openPage) return Promise.resolve(null);
	return new Promise<string[] | null>((resolve) => {
		let result: string[] | null = null;
		host.openPage!("Organize slides", (shadow, close) => {
			const mount = document.createElement("div");
			mount.className = "slide-organizer-root";
			shadow.append(mount);
			const root = createRoot(mount);
			root.render(
				<SlideOrganizer
					deck={deck}
					ids={ids}
					current={current}
					cancel={close}
					apply={(order) => {
						if (valid()) result = order;
						close();
					}}
				/>,
			);
			return () => {
				root.unmount();
				mount.remove();
				resolve(result);
			};
		});
	});
}

export function SlideOrganizer({
	deck,
	ids,
	current,
	apply,
	cancel,
}: {
	deck: SlideDeck;
	ids: string[];
	current: string;
	apply: (order: string[]) => void;
	cancel: () => void;
}) {
	const [order, setOrder] = useState(ids),
		[selected, select] = useState(current),
		[announcement, announce] = useState("");
	const position = order.indexOf(selected);
	const changed = order.some((id, index) => ids[index] !== id);
	function move(id: string, target: number) {
		const from = order.indexOf(id);
		if (from < 0 || target < 0 || target >= order.length || from === target)
			return;
		const next = [...order];
		next.splice(from, 1);
		next.splice(target, 0, id);
		setOrder(next);
		select(id);
		announce(`Slide moved to position ${target + 1} of ${order.length}.`);
	}
	return (
		<div className="slide-organizer">
			<p>
				Drag a handle to reorder slides, or select a slide and use the arrows.
			</p>
			<div className="sr-only" role="status" aria-live="polite">
				{announcement}
			</div>
			<DragDropProvider
				plugins={plugins}
				sensors={sensors}
				onDragEnd={(event) => {
					const source = event.operation.source;
					if (event.canceled || !source) return;
					const target =
						"index" in source && typeof source.index === "number"
							? source.index
							: order.indexOf(String(event.operation.target?.id));
					move(String(source.id), target);
				}}
			>
				<div className="slide-organizer-grid">
					{order.map((id, index) => (
						<SlideTile
							key={id}
							id={id}
							index={index}
							selected={selected === id}
							onSelect={() => select(id)}
							deck={deck}
							originalIndex={ids.indexOf(id)}
						/>
					))}
				</div>
			</DragDropProvider>
			<div className="slide-organizer-actions">
				<ToolIconButton
					icon="arrow-left"
					label="Move earlier"
					disabled={position <= 0}
					onClick={() => move(selected, position - 1)}
				/>
				<ToolIconButton
					icon="arrow-right"
					label="Move later"
					disabled={position < 0 || position === order.length - 1}
					onClick={() => move(selected, position + 1)}
				/>
				<span />
				<button onClick={cancel}>Cancel</button>
				<button
					className="primary-button"
					disabled={!changed}
					onClick={() => apply(order)}
				>
					Apply
				</button>
			</div>
		</div>
	);
}

function SlideTile({
	id,
	index,
	selected,
	onSelect,
	deck,
	originalIndex,
}: {
	id: string;
	index: number;
	selected: boolean;
	onSelect: () => void;
	deck: SlideDeck;
	originalIndex: number;
}) {
	const { ref, handleRef, isDragging } = useSortable({
		id,
		index,
		transition: { idle: true },
	});
	return (
		<article
			ref={ref}
			className="slide-organizer-tile"
			data-selected={selected || undefined}
			data-dragging={isDragging || undefined}
		>
			<button
				className="slide-organizer-select"
				aria-label={`Select slide ${index + 1}`}
				aria-pressed={selected}
				onClick={onSelect}
			>
				<span
					className="slide-thumbnail-canvas"
					style={{
						width: 104,
						height: (104 * deck.size.height) / deck.size.width,
					}}
				>
					<ThumbnailScene
						slide={deck.slides[originalIndex]}
						{...deck.size}
						selected={selected}
					/>
				</span>
			</button>
			<div>
				<span>{index + 1}</span>
				<button
					ref={handleRef}
					className="slide-organizer-drag"
					aria-label={`Reorder slide ${index + 1}`}
					data-label="Reorder slide"
				>
					<Icon name="drag" />
				</button>
			</div>
		</article>
	);
}
const plugins = [AutoScroller, Feedback];
const sensors = [
	PointerSensor.configure({
		activationConstraints: [
			new PointerActivationConstraints.Distance({ value: 6 }),
		],
	}),
	KeyboardSensor,
];
