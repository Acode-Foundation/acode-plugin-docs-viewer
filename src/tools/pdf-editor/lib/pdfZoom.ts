export interface PdfZoomPoint {
	clientX: number;
	clientY: number;
}

export interface PdfZoomAnchor extends PdfZoomPoint {
	pageId: string;
	pageX: number;
	pageY: number;
}

/** Hidden custom tabs have zero geometry; never use it as a reading position. */
export function pdfElementBounds(element: HTMLElement) {
	if (!element.isConnected) return;
	const bounds = element.getBoundingClientRect();
	if (
		bounds.width <= 0 ||
		bounds.height <= 0 ||
		![
			bounds.left,
			bounds.top,
			bounds.right,
			bounds.bottom,
			bounds.width,
			bounds.height,
		].every(Number.isFinite)
	)
		return;
	return bounds;
}

export function capturePdfZoomAnchor(
	container: HTMLElement,
	point?: PdfZoomPoint,
): PdfZoomAnchor | undefined {
	const containerBounds = pdfElementBounds(container);
	if (!containerBounds) return;
	const clientX =
		point?.clientX ?? containerBounds.left + containerBounds.width / 2;
	const clientY =
		point?.clientY ?? containerBounds.top + containerBounds.height / 2;
	const page = findNearestPage(container, { clientX, clientY });
	if (!page?.dataset.pageId) return;
	const pageBounds = page.getBoundingClientRect();
	return {
		pageId: page.dataset.pageId,
		pageX: clamp((clientX - pageBounds.left) / pageBounds.width),
		pageY: clamp((clientY - pageBounds.top) / pageBounds.height),
		clientX,
		clientY,
	};
}

export function restorePdfZoomAnchor(
	container: HTMLElement,
	anchor: PdfZoomAnchor,
) {
	if (!pdfElementBounds(container)) return;
	const page = Array.from(
		container.querySelectorAll<HTMLElement>("[data-page-id]"),
	).find((candidate) => candidate.dataset.pageId === anchor.pageId);
	if (!page) return;
	const bounds = pdfElementBounds(page);
	if (!bounds) return;
	container.scrollLeft +=
		bounds.left + bounds.width * anchor.pageX - anchor.clientX;
	container.scrollTop +=
		bounds.top + bounds.height * anchor.pageY - anchor.clientY;
}

export function movePdfZoomAnchor(
	anchor: PdfZoomAnchor,
	point: PdfZoomPoint,
): PdfZoomAnchor {
	return { ...anchor, ...point };
}

function findNearestPage(container: HTMLElement, point: PdfZoomPoint) {
	let nearest: HTMLElement | undefined;
	let nearestDistance = Number.POSITIVE_INFINITY;
	for (const page of container.querySelectorAll<HTMLElement>(
		"[data-page-id]",
	)) {
		const bounds = pdfElementBounds(page);
		if (!bounds) continue;
		const x = Math.max(bounds.left, Math.min(bounds.right, point.clientX));
		const y = Math.max(bounds.top, Math.min(bounds.bottom, point.clientY));
		const distance = (point.clientX - x) ** 2 + (point.clientY - y) ** 2;
		if (distance >= nearestDistance) continue;
		nearest = page;
		nearestDistance = distance;
		if (distance === 0) break;
	}
	return nearest;
}

function clamp(value: number) {
	return Math.max(0, Math.min(1, value));
}
