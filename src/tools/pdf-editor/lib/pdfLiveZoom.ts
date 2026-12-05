import { pdfElementBounds, type PdfZoomAnchor } from "./pdfZoom";

export interface PdfViewportOffset {
	x: number;
	y: number;
}

export interface PdfLiveZoomPreview {
	baseHeight: number;
	baseWidth: number;
	baseZoom: number;
	container: HTMLElement;
	containerLeft: number;
	containerTop: number;
	offset: PdfViewportOffset;
	pageHeight: number;
	pageLeft: number;
	pagePointX: number;
	pagePointY: number;
	pageTop: number;
	pageWidth: number;
	pages: HTMLElement;
	pagesContentLeft: number;
	pagesContentTop: number;
	surface: HTMLElement;
	viewportHeight: number;
	viewportWidth: number;
}

interface PdfViewportAxisInput {
	anchor: number;
	baseContentStart: number;
	contentSize: number;
	pagePoint: number;
	pageSize: number;
	pageStart: number;
	viewportSize: number;
}

interface PdfViewportAxisResult {
	center: number;
	offset: number;
	scroll: number;
	surfaceSize: number;
}

const MINIMUM_VISIBLE_PAGE_SIZE = 44;

export function createPdfLiveZoomPreview(
	container: HTMLElement,
	surface: HTMLElement,
	pages: HTMLElement,
	anchor: PdfZoomAnchor,
	baseZoom: number,
	offset: PdfViewportOffset,
) {
	const page = findPage(pages, anchor.pageId);
	if (!page) return;
	const containerBounds = pdfElementBounds(container);
	const pagesBounds = pdfElementBounds(pages);
	const pageBounds = pdfElementBounds(page);
	if (!containerBounds || !pagesBounds || !pageBounds) return;
	const baseWidth = pagesBounds.width || pages.scrollWidth || pageBounds.width;
	const baseHeight =
		pagesBounds.height || pages.scrollHeight || pageBounds.height;
	if (!baseWidth || !baseHeight) return;
	const preview: PdfLiveZoomPreview = {
		baseHeight,
		baseWidth,
		baseZoom,
		container,
		containerLeft: containerBounds.left,
		containerTop: containerBounds.top,
		offset: { ...offset },
		pageHeight: pageBounds.height,
		pageLeft: pageBounds.left - pagesBounds.left,
		pagePointX:
			pageBounds.left - pagesBounds.left + pageBounds.width * anchor.pageX,
		pagePointY:
			pageBounds.top - pagesBounds.top + pageBounds.height * anchor.pageY,
		pageTop: pageBounds.top - pagesBounds.top,
		pageWidth: pageBounds.width,
		pages,
		pagesContentLeft:
			pagesBounds.left - containerBounds.left + container.scrollLeft - offset.x,
		pagesContentTop:
			pagesBounds.top - containerBounds.top + container.scrollTop - offset.y,
		surface,
		viewportHeight: containerBounds.height || container.clientHeight,
		viewportWidth: containerBounds.width || container.clientWidth,
	};
	preparePdfLiveZoomPreview(preview);
	return preview;
}

export function updatePdfLiveZoomPreview(
	preview: PdfLiveZoomPreview,
	value: number,
	anchor: PdfZoomAnchor,
) {
	if (!pdfElementBounds(preview.container) || !pdfElementBounds(preview.pages))
		return preview.offset;
	const factor = value / preview.baseZoom;
	const horizontal = resolvePdfViewportAxis({
		anchor: anchor.clientX - preview.containerLeft,
		baseContentStart: preview.pagesContentLeft,
		contentSize: preview.baseWidth * factor,
		pagePoint: preview.pagePointX * factor,
		pageSize: preview.pageWidth * factor,
		pageStart: preview.pageLeft * factor,
		viewportSize: preview.viewportWidth,
	});
	const vertical = resolvePdfViewportAxis({
		anchor: anchor.clientY - preview.containerTop,
		baseContentStart: preview.pagesContentTop,
		contentSize: preview.baseHeight * factor,
		pagePoint: preview.pagePointY * factor,
		pageSize: preview.pageHeight * factor,
		pageStart: preview.pageTop * factor,
		viewportSize: preview.viewportHeight,
	});
	preview.offset = { x: horizontal.offset, y: vertical.offset };
	preview.surface.style.width = `${horizontal.surfaceSize}px`;
	preview.surface.style.height = `${vertical.surfaceSize}px`;
	preview.pages.style.transform = createTransform(
		horizontal.center + horizontal.offset,
		vertical.center + vertical.offset,
		factor,
	);
	preview.container.scrollLeft = horizontal.scroll;
	preview.container.scrollTop = vertical.scroll;
	return preview.offset;
}

export function finishPdfLiveZoomPreview(
	preview: PdfLiveZoomPreview,
	anchor: PdfZoomAnchor,
) {
	clearPdfLiveZoomPreview(preview);
	return restorePdfViewportAnchor(
		preview.container,
		preview.pages,
		anchor,
		preview.offset,
	);
}

export function restorePdfViewportAnchor(
	container: HTMLElement,
	pages: HTMLElement,
	anchor: PdfZoomAnchor,
	offset: PdfViewportOffset,
) {
	const page = findPage(pages, anchor.pageId);
	if (!page || !pdfElementBounds(container) || !pdfElementBounds(page))
		return offset;
	applyPdfViewportOffset(pages, offset);
	const pageBounds = page.getBoundingClientRect();
	const pointX = pageBounds.left + pageBounds.width * anchor.pageX;
	const pointY = pageBounds.top + pageBounds.height * anchor.pageY;
	const previousScrollLeft = container.scrollLeft;
	const previousScrollTop = container.scrollTop;
	container.scrollLeft = previousScrollLeft + pointX - anchor.clientX;
	container.scrollTop = previousScrollTop + pointY - anchor.clientY;
	const nextOffset = clampPdfViewportOffset(container, page, {
		x:
			offset.x -
			(pointX - anchor.clientX - (container.scrollLeft - previousScrollLeft)),
		y:
			offset.y -
			(pointY - anchor.clientY - (container.scrollTop - previousScrollTop)),
	});
	return settlePdfViewportOffset(container, pages, nextOffset);
}

/** The offset keeps the pinch point under the fingers while they are down.
 * At rest it becomes scroll: native one-finger panning cannot move an offset,
 * so a page left off-centre (e.g. after zooming out) would stay stuck there. */
function settlePdfViewportOffset(
	container: HTMLElement,
	pages: HTMLElement,
	offset: PdfViewportOffset,
): PdfViewportOffset {
	applyPdfViewportOffset(pages, { x: 0, y: 0 });
	container.scrollLeft -= offset.x;
	container.scrollTop -= offset.y;
	return { x: 0, y: 0 };
}

export function constrainPdfViewportOffset(
	container: HTMLElement,
	pages: HTMLElement,
	offset: PdfViewportOffset,
) {
	if (!pdfElementBounds(container) || !pdfElementBounds(pages)) return offset;
	applyPdfViewportOffset(pages, offset);
	const anchor = findNearestPage(container);
	if (!anchor) return offset;
	const nextOffset = clampPdfViewportOffset(container, anchor, offset);
	return settlePdfViewportOffset(container, pages, nextOffset);
}

export function applyPdfViewportOffset(
	pages: HTMLElement,
	offset: PdfViewportOffset,
) {
	if (offset.x === 0 && offset.y === 0) {
		pages.style.removeProperty("transform");
		return;
	}
	pages.style.transform = createTransform(offset.x, offset.y, 1);
}

export function clearPdfLiveZoomPreview(preview?: PdfLiveZoomPreview) {
	if (!preview) return;
	delete preview.surface.dataset.liveZoom;
	preview.surface.style.removeProperty("height");
	preview.surface.style.removeProperty("min-height");
	preview.surface.style.removeProperty("min-width");
	preview.surface.style.removeProperty("width");
	preview.pages.style.removeProperty("height");
	preview.pages.style.removeProperty("min-width");
	preview.pages.style.removeProperty("transform");
	preview.pages.style.removeProperty("width");
}

function preparePdfLiveZoomPreview(preview: PdfLiveZoomPreview) {
	preview.surface.dataset.liveZoom = "";
	preview.surface.style.width = `${Math.max(
		preview.viewportWidth,
		preview.baseWidth,
	)}px`;
	preview.surface.style.height = `${Math.max(
		preview.viewportHeight,
		preview.baseHeight,
	)}px`;
	preview.surface.style.minWidth = `${preview.viewportWidth}px`;
	preview.surface.style.minHeight = `${preview.viewportHeight}px`;
	preview.pages.style.width = `${preview.baseWidth}px`;
	preview.pages.style.height = `${preview.baseHeight}px`;
	preview.pages.style.minWidth = `${preview.baseWidth}px`;
}

function resolvePdfViewportAxis(
	input: PdfViewportAxisInput,
): PdfViewportAxisResult {
	const surfaceSize = Math.max(input.viewportSize, input.contentSize);
	const center = Math.max(0, (surfaceSize - input.contentSize) / 2);
	const maximumScroll = Math.max(0, surfaceSize - input.viewportSize);
	const desiredScroll =
		input.baseContentStart + center + input.pagePoint - input.anchor;
	const scroll = clamp(desiredScroll, 0, maximumScroll);
	const residualOffset = scroll - desiredScroll;
	const pageStart = input.baseContentStart + center + input.pageStart - scroll;
	const minimumOffset =
		MINIMUM_VISIBLE_PAGE_SIZE - (pageStart + input.pageSize);
	const maximumOffset =
		input.viewportSize - MINIMUM_VISIBLE_PAGE_SIZE - pageStart;
	return {
		center,
		offset: clamp(residualOffset, minimumOffset, maximumOffset),
		scroll,
		surfaceSize,
	};
}

function clampPdfViewportOffset(
	container: HTMLElement,
	page: HTMLElement,
	offset: PdfViewportOffset,
) {
	const containerBounds = container.getBoundingClientRect();
	const pageBounds = page.getBoundingClientRect();
	const pageLeft = pageBounds.left - offset.x;
	const pageTop = pageBounds.top - offset.y;
	return {
		x: clamp(
			offset.x,
			containerBounds.left +
				MINIMUM_VISIBLE_PAGE_SIZE -
				(pageLeft + pageBounds.width),
			containerBounds.right - MINIMUM_VISIBLE_PAGE_SIZE - pageLeft,
		),
		y: clamp(
			offset.y,
			containerBounds.top +
				MINIMUM_VISIBLE_PAGE_SIZE -
				(pageTop + pageBounds.height),
			containerBounds.bottom - MINIMUM_VISIBLE_PAGE_SIZE - pageTop,
		),
	};
}

function findPage(pages: HTMLElement, pageId: string) {
	return Array.from(pages.querySelectorAll<HTMLElement>("[data-page-id]")).find(
		(candidate) => candidate.dataset.pageId === pageId,
	);
}

function findNearestPage(container: HTMLElement) {
	const bounds = container.getBoundingClientRect();
	const centerX = bounds.left + bounds.width / 2;
	const centerY = bounds.top + bounds.height / 2;
	let nearest: HTMLElement | undefined;
	let nearestDistance = Number.POSITIVE_INFINITY;
	for (const page of container.querySelectorAll<HTMLElement>(
		"[data-page-id]",
	)) {
		const pageBounds = pdfElementBounds(page);
		if (!pageBounds) continue;
		const x = clamp(centerX, pageBounds.left, pageBounds.right);
		const y = clamp(centerY, pageBounds.top, pageBounds.bottom);
		const distance = (centerX - x) ** 2 + (centerY - y) ** 2;
		if (distance >= nearestDistance) continue;
		nearest = page;
		nearestDistance = distance;
	}
	return nearest;
}

function createTransform(x: number, y: number, scale: number) {
	return `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
}

function clamp(value: number, minimum: number, maximum: number) {
	return Math.max(minimum, Math.min(maximum, value));
}
