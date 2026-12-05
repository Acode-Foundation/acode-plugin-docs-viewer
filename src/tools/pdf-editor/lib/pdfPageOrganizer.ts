import type { PdfPageState } from "types/pdf";

export function orderSelectedPageIds(
	pages: PdfPageState[],
	selectedPageIds: string[],
) {
	const selectedIds = new Set(selectedPageIds);
	return pages
		.filter((page) => selectedIds.has(page.id))
		.map((page) => page.id);
}

export function getDropTargetIndex(
	pages: PdfPageState[],
	draggedPageId: string,
	targetPageId: string,
) {
	const draggedIndex = pages.findIndex((page) => page.id === draggedPageId);
	const targetIndex = pages.findIndex((page) => page.id === targetPageId);
	if (draggedIndex < 0 || targetIndex < 0 || draggedIndex === targetIndex)
		return undefined;
	return targetIndex > draggedIndex ? targetIndex + 1 : targetIndex;
}

export function getSortableMoveTargetIndex(
	initialIndex: number,
	finalIndex: number,
) {
	if (initialIndex < 0 || finalIndex < 0 || initialIndex === finalIndex)
		return undefined;
	return finalIndex > initialIndex ? finalIndex + 1 : finalIndex;
}

export function getNearestPageId(
	previousPages: PdfPageState[],
	nextPages: PdfPageState[],
	currentPageId: string,
) {
	if (nextPages.some((page) => page.id === currentPageId)) return currentPageId;
	const previousIndex = Math.max(
		0,
		previousPages.findIndex((page) => page.id === currentPageId),
	);
	return nextPages[Math.min(previousIndex, nextPages.length - 1)]?.id ?? "";
}
