const MAX_TAP_MOVEMENT = 12;
const MAX_SCROLL_MOVEMENT = 2;

interface PdfTapPointer {
	button: number;
	clientX: number;
	clientY: number;
	isPrimary: boolean;
	pointerId: number;
}

export interface PdfTapIntent {
	moved: boolean;
	pointerId: number;
	scroll?: HTMLElement;
	scrollLeft: number;
	scrollTop: number;
	startX: number;
	startY: number;
}

export function createPdfTapIntent(
	event: PdfTapPointer,
	scroll?: HTMLElement | null,
) {
	if (event.button > 0 || event.isPrimary === false) return;
	return {
		moved: false,
		pointerId: event.pointerId,
		scroll: scroll ?? undefined,
		scrollLeft: scroll?.scrollLeft ?? 0,
		scrollTop: scroll?.scrollTop ?? 0,
		startX: event.clientX,
		startY: event.clientY,
	} satisfies PdfTapIntent;
}

export function updatePdfTapIntent(
	intent: PdfTapIntent,
	event: Pick<PdfTapPointer, "clientX" | "clientY" | "pointerId">,
) {
	if (intent.pointerId !== event.pointerId) return false;
	if (
		Math.hypot(event.clientX - intent.startX, event.clientY - intent.startY) >
		MAX_TAP_MOVEMENT
	)
		intent.moved = true;
	return true;
}

export function isCompletedPdfTap(
	intent: PdfTapIntent,
	event: Pick<PdfTapPointer, "pointerId">,
) {
	return (
		intent.pointerId === event.pointerId &&
		!intent.moved &&
		!pdfTapIntentScrolled(intent)
	);
}

export function isPdfAnnotationTarget(target: EventTarget | null) {
	return (
		target instanceof Element &&
		Boolean(target.closest("[data-pdf-annotation]"))
	);
}

function pdfTapIntentScrolled(intent: PdfTapIntent) {
	if (!intent.scroll) return false;
	return (
		Math.abs(intent.scroll.scrollLeft - intent.scrollLeft) >
			MAX_SCROLL_MOVEMENT ||
		Math.abs(intent.scroll.scrollTop - intent.scrollTop) > MAX_SCROLL_MOVEMENT
	);
}
