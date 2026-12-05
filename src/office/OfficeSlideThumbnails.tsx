import { SlideScene } from "./SlideScene";
import type { SlideDeck } from "./slideDeck";
import DocumentThumbnails from "../components/DocumentThumbnails";

export default function OfficeSlideThumbnails({
	deck,
	ids,
	index,
	disabled,
	editable,
	onSelect,
	onAction,
	onDragReady,
}: {
	deck: SlideDeck;
	ids: string[];
	index: number;
	disabled: boolean;
	editable: boolean;
	onSelect: (index: number) => Promise<void>;
	onAction: (action: string, value?: unknown) => Promise<unknown>;
	onDragReady?: () => void;
}) {
	return (
		<DocumentThumbnails
			label="Slides"
			selected={ids[index]}
			disabled={disabled}
			onDragReady={onDragReady}
			items={deck.slides.map((slide, position) => ({
				id: ids[position],
				label: `Slide ${position + 1}`,
				preview: (
					<div
						style={{
							position: "relative",
							width: 130,
							height: (130 * deck.size.height) / deck.size.width,
						}}
					>
						<SlideScene
							slide={slide}
							{...deck.size}
							scale={130 / deck.size.width}
						/>
					</div>
				),
			}))}
			onSelect={(id) => {
				void onSelect(ids.indexOf(id)).catch(console.error);
			}}
			addLabel="Add slide"
			onAdd={
				editable
					? () => {
							void onAction("add-slide", "end").catch(console.error);
						}
					: undefined
			}
			onDuplicate={
				editable
					? () => {
							void onAction("duplicate-slide").catch(console.error);
						}
					: undefined
			}
			onDelete={
				editable
					? () => {
							void onAction("delete-slide").catch(console.error);
						}
					: undefined
			}
			onReorder={
				editable
					? (order) => {
							void onAction("move-slide", order).catch(console.error);
						}
					: undefined
			}
		/>
	);
}
