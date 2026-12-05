import type { PdfPageState, PdfPoint } from "types/pdf";
import transferPdfAnnotation, {
	type PdfAnnotationTransfer,
	type PdfTransferableAnnotation,
} from "./pdfAnnotationTransfer";

const AUTO_SCROLL_EDGE = 72;
const AUTO_SCROLL_SPEED = 900;

export interface PdfAnnotationMoveRequest {
	annotation: PdfTransferableAnnotation;
	element: HTMLButtonElement;
	page: PdfPageState;
	pointer: {
		button: number;
		clientX: number;
		clientY: number;
		isPrimary: boolean;
		pointerId: number;
	};
}

export type PdfAnnotationMoveHandler = (
	request: PdfAnnotationMoveRequest,
) => void;

export interface PdfAnnotationMoveState {
	annotation: PdfTransferableAnnotation;
	baseRect: DOMRect;
	currentPointer: PdfPoint;
	element: HTMLButtonElement;
	frame?: number;
	grabOffset: PdfPoint;
	lastFrameTime: number;
	moved: boolean;
	pointerId: number;
	preview: HTMLButtonElement;
	previousVisibility: string;
	sourcePage: PdfPageState;
	sourcePointer: PdfPoint;
	startPointer: PdfPoint;
	targetElement?: HTMLElement;
	transfer?: PdfAnnotationTransfer;
}

export function createPdfAnnotationMoveRequest(
	event: React.PointerEvent<HTMLButtonElement>,
	annotation: PdfTransferableAnnotation,
	page: PdfPageState,
): PdfAnnotationMoveRequest {
	return {
		annotation,
		element: event.currentTarget,
		page,
		pointer: {
			button: event.button,
			clientX: event.clientX,
			clientY: event.clientY,
			isPrimary: event.isPrimary,
			pointerId: event.pointerId,
		},
	};
}

export function createPdfAnnotationMove(
	request: PdfAnnotationMoveRequest,
	viewer: HTMLDivElement,
	pagesRoot: HTMLDivElement,
) {
	if (!request.pointer.isPrimary || request.pointer.button > 0) return;
	const pageElement = request.element.closest<HTMLElement>(".pdf-page");
	if (!pageElement || !pagesRoot.contains(pageElement)) return;
	const pageRect = pageElement.getBoundingClientRect();
	const baseRect = request.element.getBoundingClientRect();
	if (
		pageRect.width <= 0 ||
		pageRect.height <= 0 ||
		baseRect.width <= 0 ||
		baseRect.height <= 0
	)
		return;
	viewer.setPointerCapture(request.pointer.pointerId);
	const preview = createPreview(request.element, baseRect);
	const previousVisibility = request.element.style.visibility;
	request.element.style.visibility = "hidden";
	const currentPointer = {
		x: request.pointer.clientX,
		y: request.pointer.clientY,
	};
	return {
		annotation: request.annotation,
		baseRect,
		currentPointer,
		element: request.element,
		grabOffset: {
			x: clamp((currentPointer.x - baseRect.left) / baseRect.width),
			y: clamp((currentPointer.y - baseRect.top) / baseRect.height),
		},
		lastFrameTime: performance.now(),
		moved: false,
		pointerId: request.pointer.pointerId,
		preview,
		previousVisibility,
		sourcePage: request.page,
		sourcePointer: readPagePoint(currentPointer, pageRect),
		startPointer: currentPointer,
	} satisfies PdfAnnotationMoveState;
}

export function updatePdfAnnotationMove(
	move: PdfAnnotationMoveState,
	pagesRoot: HTMLDivElement,
	pages: PdfPageState[],
) {
	const root = pagesRoot.getRootNode() as ShadowRoot;
	const pageElement = root
		.elementFromPoint(move.currentPointer.x, move.currentPointer.y)
		?.closest<HTMLElement>(".pdf-page");
	const pageId = pageElement?.dataset.pageId;
	const page = pages.find((candidate) => candidate.id === pageId);
	if (!pageElement || !page || !pagesRoot.contains(pageElement)) {
		setTarget(move, undefined);
		move.transfer = undefined;
		positionPreviewAtPointer(move);
		return;
	}
	const pageRect = pageElement.getBoundingClientRect();
	const transfer = transferPdfAnnotation({
		annotation: move.annotation,
		grabOffset: move.grabOffset,
		pointer: readPagePoint(move.currentPointer, pageRect),
		sourcePage: move.sourcePage,
		sourcePointer: move.sourcePointer,
		targetPage: page,
	});
	move.transfer = transfer;
	setTarget(move, pageElement);
	positionPreview(move, transfer, pageRect);
}

export function cleanupPdfAnnotationMove(
	move: PdfAnnotationMoveState,
	scroll: HTMLDivElement | null,
) {
	if (move.frame !== undefined) cancelAnimationFrame(move.frame);
	setTarget(move, undefined);
	move.preview.remove();
	if (move.element.isConnected)
		move.element.style.visibility = move.previousVisibility;
	if (scroll?.hasPointerCapture(move.pointerId))
		scroll.releasePointerCapture(move.pointerId);
}

export function getPdfAutoScrollSpeed(pointerY: number, bounds: DOMRect) {
	if (pointerY < bounds.top + AUTO_SCROLL_EDGE)
		return (
			-Math.min(
				1,
				(bounds.top + AUTO_SCROLL_EDGE - pointerY) / AUTO_SCROLL_EDGE,
			) * AUTO_SCROLL_SPEED
		);
	if (pointerY > bounds.bottom - AUTO_SCROLL_EDGE)
		return (
			Math.min(
				1,
				(pointerY - (bounds.bottom - AUTO_SCROLL_EDGE)) / AUTO_SCROLL_EDGE,
			) * AUTO_SCROLL_SPEED
		);
	return 0;
}

function createPreview(element: HTMLButtonElement, bounds: DOMRect) {
	const preview = element.cloneNode(true) as HTMLButtonElement;
	preview.classList.add("pdf-annotation-move-preview");
	preview.setAttribute("aria-hidden", "true");
	preview.tabIndex = -1;
	preview.style.left = "0";
	preview.style.top = "0";
	preview.style.width = `${bounds.width}px`;
	preview.style.height = `${bounds.height}px`;
	(element.getRootNode() as ShadowRoot).append(preview);
	return preview;
}

function positionPreview(
	move: PdfAnnotationMoveState,
	transfer: PdfAnnotationTransfer,
	pageRect: DOMRect,
) {
	const left = pageRect.left + transfer.displayBox.x * pageRect.width;
	const top = pageRect.top + transfer.displayBox.y * pageRect.height;
	const width = transfer.displayBox.width * pageRect.width;
	const height = transfer.displayBox.height * pageRect.height;
	const origin = (
		move.preview.getRootNode() as ShadowRoot
	).host.getBoundingClientRect();
	move.preview.style.transform = `translate3d(${left - origin.left}px, ${top - origin.top}px, 0) scale(${width / move.baseRect.width}, ${height / move.baseRect.height})`;
}

function positionPreviewAtPointer(move: PdfAnnotationMoveState) {
	const left = move.currentPointer.x - move.grabOffset.x * move.baseRect.width;
	const top = move.currentPointer.y - move.grabOffset.y * move.baseRect.height;
	const origin = (
		move.preview.getRootNode() as ShadowRoot
	).host.getBoundingClientRect();
	move.preview.style.transform = `translate3d(${left - origin.left}px, ${top - origin.top}px, 0)`;
}

function setTarget(move: PdfAnnotationMoveState, element?: HTMLElement) {
	if (move.targetElement === element) return;
	if (move.targetElement)
		delete move.targetElement.dataset.annotationDropTarget;
	move.targetElement = element;
	if (element) element.dataset.annotationDropTarget = "";
}

function readPagePoint(pointer: PdfPoint, bounds: DOMRect) {
	return {
		x: clamp((pointer.x - bounds.left) / bounds.width),
		y: clamp((pointer.y - bounds.top) / bounds.height),
	};
}

function clamp(value: number) {
	return Math.max(0, Math.min(1, value));
}
