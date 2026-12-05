import type {
	PdfBox,
	PdfInkAnnotation,
	PdfPageState,
	PdfPoint,
} from "types/pdf";
import {
	getRotatedPageSize,
	toRotatedPoint,
	toUnrotatedPoint,
} from "./pdfCoordinates";

const MIN_STROKE_SCALE = 0.125;

export function getPdfInkWidth(annotation: PdfInkAnnotation) {
	return annotation.width * annotation.strokeScale;
}

export function getPdfInkBounds(
	annotation: PdfInkAnnotation,
	page: PdfPageState,
	rotation: PdfPageState["rotation"],
): PdfBox {
	const points = getRotatedPoints(annotation, rotation);
	const pageSize = getRotatedPageSize(page, rotation);
	const halfWidth = getPdfInkWidth(annotation) / 2;
	const paddingX = halfWidth / pageSize.width;
	const paddingY = halfWidth / pageSize.height;
	const xs = points.map((point) => point.x);
	const ys = points.map((point) => point.y);
	const left = Math.max(0, Math.min(...xs) - paddingX);
	const top = Math.max(0, Math.min(...ys) - paddingY);
	const right = Math.min(1, Math.max(...xs) + paddingX);
	const bottom = Math.min(1, Math.max(...ys) + paddingY);
	return {
		x: left,
		y: top,
		width: right - left,
		height: bottom - top,
	};
}

export function getPdfInkHitBounds(
	annotation: PdfInkAnnotation,
	page: PdfPageState,
	rotation: PdfPageState["rotation"],
	scale: number,
	minimumSize = 44,
): PdfBox {
	const bounds = getPdfInkBounds(annotation, page, rotation);
	const pageSize = getRotatedPageSize(page, rotation);
	const minimumWidth = Math.min(1, minimumSize / (pageSize.width * scale));
	const minimumHeight = Math.min(1, minimumSize / (pageSize.height * scale));
	const width = Math.max(bounds.width, minimumWidth);
	const height = Math.max(bounds.height, minimumHeight);
	return {
		x: clamp(bounds.x - (width - bounds.width) / 2, 0, 1 - width),
		y: clamp(bounds.y - (height - bounds.height) / 2, 0, 1 - height),
		width,
		height,
	};
}

export function movePdfInk(
	annotation: PdfInkAnnotation,
	page: PdfPageState,
	rotation: PdfPageState["rotation"],
	delta: PdfPoint,
) {
	const box = getPdfInkBounds(annotation, page, rotation);
	const x = clamp(delta.x, -box.x, 1 - box.x - box.width);
	const y = clamp(delta.y, -box.y, 1 - box.y - box.height);
	return transformPdfInk(annotation, rotation, (point) => ({
		x: point.x + x,
		y: point.y + y,
	}));
}

export function resizePdfInk(
	annotation: PdfInkAnnotation,
	page: PdfPageState,
	rotation: PdfPageState["rotation"],
	desiredFactor: number,
) {
	const box = getPdfInkBounds(annotation, page, rotation);
	const minimumFactor = MIN_STROKE_SCALE / annotation.strokeScale;
	const maximumFactor = Math.min(
		box.width ? (1 - box.x) / box.width : 1,
		box.height ? (1 - box.y) / box.height : 1,
	);
	const factor = clamp(desiredFactor, minimumFactor, maximumFactor);
	const next = transformPdfInk(annotation, rotation, (point) => ({
		x: box.x + (point.x - box.x) * factor,
		y: box.y + (point.y - box.y) * factor,
	}));
	return { ...next, strokeScale: annotation.strokeScale * factor };
}

function getRotatedPoints(
	annotation: PdfInkAnnotation,
	rotation: PdfPageState["rotation"],
) {
	return annotation.strokes
		.flat()
		.map((point) => toRotatedPoint(point, rotation));
}

function transformPdfInk(
	annotation: PdfInkAnnotation,
	rotation: PdfPageState["rotation"],
	transform: (point: PdfPoint) => PdfPoint,
): PdfInkAnnotation {
	return {
		...annotation,
		strokes: annotation.strokes.map((stroke) =>
			stroke.map((point) =>
				toUnrotatedPoint(transform(toRotatedPoint(point, rotation)), rotation),
			),
		),
	};
}

function clamp(value: number, minimum: number, maximum: number) {
	return Math.max(minimum, Math.min(maximum, value));
}
