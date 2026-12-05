import { SlideScene } from "./SlideScene";
import type { SlideDeck } from "./slideDeck";
import DocumentPlayer from "../components/DocumentPlayer";

export default function OfficeSlidePlayer({
	deck,
	start,
	close,
}: {
	deck: SlideDeck;
	start: number;
	close: () => void;
	onError?: (error: unknown) => void;
}) {
	return (
		<DocumentPlayer
			count={deck.slides.length}
			start={start}
			{...deck.size}
			onClose={close}
			renderPage={(index, scale) => (
				<SlideScene slide={deck.slides[index]} {...deck.size} scale={scale} />
			)}
		/>
	);
}
