import useMediaQuery from "lib/useMediaQuery";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import { usePreferences } from "preferences/PreferencesContext";
import {
	type Ref,
	useCallback,
	useEffect,
	useImperativeHandle,
	useRef,
	useState,
} from "react";
import type { PdfSessionState, PdfTextPlacement } from "types/pdf";
import type { PdfAnnotationDefaults } from "./lib/pdfAnnotationDefaults";
import type { PdfSessionAction } from "./lib/pdfSessionReducer";
import PdfPage from "./PdfPage";
import usePdfAnnotationDeselect from "./usePdfAnnotationDeselect";
import { pdfElementBounds } from "./lib/pdfZoom";
import usePdfAnnotationMove from "./usePdfAnnotationMove";
import usePdfZoomController, {
	type PdfPinchZoomEvent,
	type PdfViewerHandle,
} from "./usePdfZoomController";

export type { PdfViewerHandle } from "./usePdfZoomController";

interface PdfViewerProps {
	initialScroll?: {
		left: number;
		top: number;
		offset?: { x: number; y: number };
	};
	annotationDefaults: PdfAnnotationDefaults;
	currentPageId: string;
	disabled: boolean;
	documents: ReadonlyMap<string, PDFDocumentProxy>;
	session: PdfSessionState;
	viewerRef: Ref<PdfViewerHandle>;
	zoom: number;
	dispatch: (action: PdfSessionAction) => void;
	onCurrentPage: (pageId: string) => void;
	onRequestText: (placement: PdfTextPlacement) => void;
	onToolHint: (message: string, duration?: number) => void;
	onZoom: (zoom: number) => void;
}

export default function PdfViewer({
	initialScroll,
	annotationDefaults,
	currentPageId,
	disabled,
	documents,
	session,
	viewerRef,
	zoom,
	dispatch,
	onCurrentPage,
	onRequestText,
	onToolHint,
	onZoom,
}: PdfViewerProps) {
	const { haptic } = usePreferences();
	const scroll = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const saved = initialScroll;
		if (!saved) return;
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() =>
				scroll.current?.scrollTo(saved.left, saved.top),
			);
		});
		return () => cancelAnimationFrame(frame);
	}, []);
	const surface = useRef<HTMLDivElement>(null);
	const pages = useRef<HTMLDivElement>(null);
	const zoomFeedback = useRef<HTMLOutputElement>(null);
	const [availableWidth, setAvailableWidth] = useState(760);
	const mobile = useMediaQuery("(max-width: 760px)");
	const handlePinchZoom = useCallback(
		(event: PdfPinchZoomEvent) => {
			const output = zoomFeedback.current;
			if (!mobile || !output) return;
			output.hidden = false;
			output.textContent = `${Math.round(event.value)}%`;
			if (event.phase === "end") output.dataset.ending = "";
			else delete output.dataset.ending;
		},
		[mobile],
	);
	const {
		getNavigationGesture,
		navigationGesture,
		updatePointer,
		zoomBy,
		zoomTo,
	} = usePdfZoomController(scroll, surface, pages, zoom, onZoom, {
		initialOffset: initialScroll?.offset,
		onPinchZoom: handlePinchZoom,
		onSnapTo100: haptic,
		snapTo100: mobile,
	});
	const annotationMove = usePdfAnnotationMove(
		scroll,
		pages,
		session.pages,
		dispatch,
		onCurrentPage,
	);
	const updateDeselectPointer = usePdfAnnotationDeselect(
		scroll,
		!disabled &&
			session.activeTool === "select" &&
			Boolean(session.selectedAnnotationId),
		dispatch,
	);

	useEffect(() => {
		const element = scroll.current;
		if (!element) return;
		const update = () => {
			if (pdfElementBounds(element))
				setAvailableWidth(
					Math.max(240, Math.min(940, element.clientWidth - 48)),
				);
		};
		const observer = new ResizeObserver(update);
		observer.observe(element);
		update();
		return () => observer.disconnect();
	}, []);

	useImperativeHandle(viewerRef, () => ({ zoomBy, zoomTo }), [zoomBy, zoomTo]);

	return (
		<div className="pdf-viewer">
			{mobile ? (
				<output
					ref={zoomFeedback}
					className="pdf-viewer__zoom-feedback"
					aria-hidden="true"
					hidden
					onAnimationEnd={(event) => {
						if (!("ending" in event.currentTarget.dataset)) return;
						delete event.currentTarget.dataset.ending;
						event.currentTarget.hidden = true;
					}}
				/>
			) : null}

			<div
				ref={scroll}
				className="pdf-viewer__scroll"
				onPointerDownCapture={(event) => {
					updateDeselectPointer(event, "down");
					annotationMove.updatePointer(event, "down");
					updatePointer(event, "down");
				}}
				onPointerMoveCapture={(event) => {
					updateDeselectPointer(event, "move");
					annotationMove.updatePointer(event, "move");
					updatePointer(event, "move");
				}}
				onPointerUpCapture={(event) => {
					updateDeselectPointer(event, "up");
					annotationMove.updatePointer(event, "up");
					updatePointer(event, "up");
				}}
				onPointerCancelCapture={(event) => {
					updateDeselectPointer(event, "cancel");
					annotationMove.updatePointer(event, "cancel");
					updatePointer(event, "cancel");
				}}
				onLostPointerCapture={(event) => {
					updateDeselectPointer(event, "cancel");
					annotationMove.handleLostPointerCapture(event);
				}}
			>
				<div ref={surface} className="pdf-viewer__surface">
					<div ref={pages} className="pdf-viewer__pages">
						{session.pages.map((page, index) => (
							<PdfPage
								key={page.id}
								activeTool={session.activeTool}
								annotationDefaults={annotationDefaults}
								annotations={session.annotations.filter(
									(annotation) => annotation.pageId === page.id,
								)}
								availableWidth={availableWidth}
								disabled={disabled}
								document={documents.get(page.sourceId)}
								page={page}
								pageNumber={index + 1}
								navigationGesture={navigationGesture}
								selectedAnnotationId={session.selectedAnnotationId}
								zoom={zoom}
								dispatch={dispatch}
								getNavigationGesture={getNavigationGesture}
								onCurrent={onCurrentPage}
								onMoveStart={annotationMove.start}
								onRequestText={onRequestText}
								onToolHint={onToolHint}
							/>
						))}
					</div>
				</div>
			</div>
		</div>
	);
}
