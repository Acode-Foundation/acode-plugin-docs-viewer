import type { PdfBox, PdfPageState, PdfPoint } from "types/pdf";

export function toUnrotatedPoint(
	point: PdfPoint,
	rotation: PdfPageState["rotation"],
): PdfPoint {
	switch (rotation) {
		case 90:
			return { x: point.y, y: 1 - point.x };
		case 180:
			return { x: 1 - point.x, y: 1 - point.y };
		case 270:
			return { x: 1 - point.y, y: point.x };
		default:
			return point;
	}
}

export function toRotatedPoint(
	point: PdfPoint,
	rotation: PdfPageState["rotation"],
): PdfPoint {
	switch (rotation) {
		case 90:
			return { x: 1 - point.y, y: point.x };
		case 180:
			return { x: 1 - point.x, y: 1 - point.y };
		case 270:
			return { x: point.y, y: 1 - point.x };
		default:
			return point;
	}
}

export function toUnrotatedBox(
	box: PdfBox,
	rotation: PdfPageState["rotation"],
) {
	const corners = [
		{ x: box.x, y: box.y },
		{ x: box.x + box.width, y: box.y },
		{ x: box.x, y: box.y + box.height },
		{ x: box.x + box.width, y: box.y + box.height },
	].map((point) => toUnrotatedPoint(point, rotation));
	const xs = corners.map((point) => point.x);
	const ys = corners.map((point) => point.y);
	const x = Math.min(...xs);
	const y = Math.min(...ys);
	return {
		x,
		y,
		width: Math.max(...xs) - x,
		height: Math.max(...ys) - y,
	};
}

export function toRotatedBox(box: PdfBox, rotation: PdfPageState["rotation"]) {
	const corners = [
		{ x: box.x, y: box.y },
		{ x: box.x + box.width, y: box.y },
		{ x: box.x, y: box.y + box.height },
		{ x: box.x + box.width, y: box.y + box.height },
	].map((point) => toRotatedPoint(point, rotation));
	const xs = corners.map((point) => point.x);
	const ys = corners.map((point) => point.y);
	const x = Math.min(...xs);
	const y = Math.min(...ys);
	return {
		x,
		y,
		width: Math.max(...xs) - x,
		height: Math.max(...ys) - y,
	};
}

export function toPdfBox(box: PdfBox, width: number, height: number) {
	return {
		x: box.x * width,
		y: height - (box.y + box.height) * height,
		width: box.width * width,
		height: box.height * height,
	};
}

export function getPdfPageRotation(page: PdfPageState) {
	return (((page.sourceRotation ?? 0) + page.rotation) %
		360) as PdfPageState["rotation"];
}

export function getRotatedPageSize(
	page: Pick<PdfPageState, "height" | "width">,
	rotation: PdfPageState["rotation"],
) {
	return rotation % 180
		? { height: page.width, width: page.height }
		: { height: page.height, width: page.width };
}
