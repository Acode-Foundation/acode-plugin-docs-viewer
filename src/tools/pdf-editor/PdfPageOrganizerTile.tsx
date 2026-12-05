import { useSortable } from "@dnd-kit/react/sortable";
import Icon from "components/Icon";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import type { PdfPageState } from "types/pdf";
import PdfThumbnail from "./PdfThumbnail";

interface PdfPageOrganizerTileProps {
	autofocus: boolean;
	current: boolean;
	disabled: boolean;
	document?: PDFDocumentProxy;
	index: number;
	instructionsId: string;
	page: PdfPageState;
	selected: boolean;
	onToggle: () => void;
}

export default function PdfPageOrganizerTile({
	autofocus,
	current,
	disabled,
	document,
	index,
	instructionsId,
	page,
	selected,
	onToggle,
}: PdfPageOrganizerTileProps) {
	const { handleRef, isDragging, isDropTarget, ref } = useSortable({
		disabled,
		id: page.id,
		index,
		transition: { idle: true },
	});
	const classes = [
		"pdf-page-organizer-tile",
		selected ? "pdf-page-organizer-tile--selected" : "",
		current ? "pdf-page-organizer-tile--current" : "",
		isDragging ? "pdf-page-organizer-tile--dragging" : "",
		isDropTarget ? "pdf-page-organizer-tile--target" : "",
	]
		.filter(Boolean)
		.join(" ");
	return (
		<article ref={ref} className={classes} data-page-organizer-id={page.id}>
			<button
				ref={handleRef}
				type="button"
				className="pdf-page-organizer-tile__select"
				aria-label={`${selected ? "Deselect" : "Select"} page ${index + 1}`}
				aria-pressed={selected}
				aria-describedby={instructionsId}
				data-dialog-autofocus={autofocus || undefined}
				disabled={disabled}
				onClick={onToggle}
			>
				<PdfThumbnail document={document} maxWidth={132} page={page} />
				<span className="pdf-page-organizer-tile__label">Page {index + 1}</span>
				{selected ? (
					<span className="pdf-page-organizer-tile__check" aria-hidden="true">
						<Icon name="check" size={15} />
					</span>
				) : null}
				{current ? (
					<span
						className="pdf-page-organizer-tile__current"
						aria-hidden="true"
					/>
				) : null}
			</button>
		</article>
	);
}
