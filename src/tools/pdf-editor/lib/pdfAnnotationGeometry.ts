import type { PdfBox } from "types/pdf";

export function getProportionalScale(
	box: PdfBox,
	bounds: Pick<DOMRect, "height" | "width">,
	deltaX: number,
	deltaY: number,
) {
	const width = box.width * bounds.width;
	const height = box.height * bounds.height;
	const diagonal = width * width + height * height;
	if (!diagonal) return 1;
	return 1 + (deltaX * width + deltaY * height) / diagonal;
}
