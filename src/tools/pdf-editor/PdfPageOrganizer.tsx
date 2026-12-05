import {
	AutoScroller,
	Feedback,
	KeyboardSensor,
	PointerActivationConstraints,
	PointerSensor,
} from "@dnd-kit/dom";
import {
	DragDropProvider,
	type DragEndEvent,
	type DragStartEvent,
} from "@dnd-kit/react";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import { usePreferences } from "preferences/PreferencesContext";
import { useId, useRef, useState } from "react";
import type { PdfSessionState } from "types/pdf";
import {
	getDropTargetIndex,
	getSortableMoveTargetIndex,
	orderSelectedPageIds,
} from "./lib/pdfPageOrganizer";
import type { PdfSessionAction } from "./lib/pdfSessionReducer";
import NativeDialog from "host/NativeDialog";
import PdfIconButton from "./PdfIconButton";
import PdfPageOrganizerTile from "./PdfPageOrganizerTile";

interface PdfPageOrganizerProps {
	currentPageId: string;
	disabled: boolean;
	documents: ReadonlyMap<string, PDFDocumentProxy>;
	open: boolean;
	session: PdfSessionState;
	dispatch: (action: PdfSessionAction) => void;
	onClose: () => void;
	onCurrentPageId: (pageId: string) => void;
}

export default function PdfPageOrganizer({
	currentPageId,
	disabled,
	documents,
	open,
	session,
	dispatch,
	onClose,
	onCurrentPageId,
}: PdfPageOrganizerProps) {
	const { haptic } = usePreferences();
	const instructionsId = useId();
	const [announcement, setAnnouncement] = useState("");
	const activePageIds = useRef<string[]>([]);
	const selectedPageIds = orderSelectedPageIds(
		session.pages,
		session.selectedPageIds,
	);
	const selectedIds = new Set(selectedPageIds);
	const firstSelectedId = selectedPageIds[0];
	return (
		<NativeDialog title="Organize pages" open={open} onClose={onClose}>
			<p id={instructionsId} className="sr-only">
				To reorder a page, focus its button, press Space, use the arrow keys,
				then press Space to drop or Escape to cancel.
			</p>
			<span className="sr-only" role="status" aria-live="polite">
				{announcement}
			</span>
			<DragDropProvider
				plugins={PAGE_DRAG_PLUGINS}
				sensors={PAGE_DRAG_SENSORS}
				onDragStart={handleDragStart}
				onDragEnd={handleDragEnd}
			>
				<div className="pdf-page-organizer__grid">
					{session.pages.map((page, index) => (
						<PdfPageOrganizerTile
							key={page.id}
							autofocus={page.id === firstSelectedId}
							current={page.id === currentPageId}
							disabled={disabled}
							document={documents.get(page.sourceId)}
							index={index}
							instructionsId={instructionsId}
							page={page}
							selected={selectedIds.has(page.id)}
							onToggle={() => togglePage(page.id)}
						/>
					))}
				</div>
			</DragDropProvider>
			<div className="pdf-page-organizer__actions">
				<PdfIconButton
					disabled={disabled || !selectedPageIds.length}
					icon="rotate-left"
					label="Rotate selected pages left"
					onClick={() =>
						dispatch({
							type: "rotate-pages",
							pageIds: selectedPageIds,
							direction: "left",
						})
					}
				/>
				<PdfIconButton
					disabled={disabled || !selectedPageIds.length}
					icon="rotate-right"
					label="Rotate selected pages right"
					onClick={() =>
						dispatch({
							type: "rotate-pages",
							pageIds: selectedPageIds,
							direction: "right",
						})
					}
				/>
				<PdfIconButton
					disabled={
						disabled ||
						!selectedPageIds.length ||
						selectedPageIds.length >= session.pages.length
					}
					icon="trash"
					label="Delete selected pages"
					onClick={() =>
						dispatch({ type: "delete-pages", pageIds: selectedPageIds })
					}
				/>
			</div>
		</NativeDialog>
	);

	function togglePage(pageId: string) {
		dispatch({
			type: "select-pages",
			pageIds: selectedIds.has(pageId)
				? selectedPageIds.filter((id) => id !== pageId)
				: [...selectedPageIds, pageId],
		});
	}

	function handleDragStart(event: DragStartEvent) {
		const draggedPageId = readDragId(event);
		if (!draggedPageId) return;
		const pageIds = selectedIds.has(draggedPageId)
			? selectedPageIds
			: [draggedPageId];
		activePageIds.current = pageIds;
		setAnnouncement(
			`Moving ${pageIds.length} ${pageIds.length === 1 ? "page" : "pages"}.`,
		);
		haptic();
		if (!selectedIds.has(draggedPageId))
			dispatch({ type: "select-pages", pageIds });
	}

	function handleDragEnd(event: DragEndEvent) {
		const draggedPageId = readDragId(event);
		const pageIds = activePageIds.current;
		activePageIds.current = [];
		setAnnouncement(
			event.canceled ? "Reordering cancelled." : "Page order updated.",
		);
		if (event.canceled || !draggedPageId) return;
		const sortableIndexes = readSortableIndexes(event);
		const targetPageId = event.operation.target?.id;
		const targetIndex = sortableIndexes
			? getSortableMoveTargetIndex(
					sortableIndexes.initialIndex,
					sortableIndexes.finalIndex,
				)
			: typeof targetPageId === "string" && !pageIds.includes(targetPageId)
				? getDropTargetIndex(session.pages, draggedPageId, targetPageId)
				: undefined;
		if (targetIndex === undefined) return;
		dispatch({ type: "move-pages", pageIds, targetIndex });
	}
}

// Default Accessibility and PreventSelection use document.body/global selection.
// Keep announcements and selection inside this document tab instead.
const PAGE_DRAG_PLUGINS = [AutoScroller, Feedback];

const PAGE_DRAG_SENSORS = [
	PointerSensor.configure({
		activationConstraints: (event) =>
			event.pointerType === "touch"
				? [
						new PointerActivationConstraints.Delay({
							value: 250,
							tolerance: 8,
						}),
					]
				: [new PointerActivationConstraints.Distance({ value: 6 })],
	}),
	KeyboardSensor,
];

function readDragId(event: DragStartEvent | DragEndEvent) {
	return typeof event.operation.source?.id === "string"
		? event.operation.source.id
		: undefined;
}

function readSortableIndexes(event: DragEndEvent) {
	const source = event.operation.source;
	if (
		!source ||
		!("initialIndex" in source) ||
		!("index" in source) ||
		typeof source.initialIndex !== "number" ||
		typeof source.index !== "number"
	)
		return undefined;
	return { initialIndex: source.initialIndex, finalIndex: source.index };
}
