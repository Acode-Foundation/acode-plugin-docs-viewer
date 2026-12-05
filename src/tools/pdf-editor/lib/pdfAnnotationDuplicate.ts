import type { PdfAnnotation, PdfBox, PdfPageState, PdfPoint } from "types/pdf";
import {
	getPdfPageRotation,
	getRotatedPageSize,
	toRotatedBox,
	toRotatedPoint,
	toUnrotatedBox,
	toUnrotatedPoint,
} from "./pdfCoordinates";
import { getPdfInkBounds } from "./pdfInk";

const DUPLICATE_OFFSET_POINTS = 12;

export default function duplicatePdfAnnotation(
	annotation: PdfAnnotation,
	page: PdfPageState,
	id: string,
): PdfAnnotation {
	const rotation = getPdfPageRotation(page);
	const bounds = getDisplayBounds(annotation, page, rotation);
	const pageSize = getRotatedPageSize(page, rotation);
	const positive = {
		x: DUPLICATE_OFFSET_POINTS / pageSize.width,
		y: DUPLICATE_OFFSET_POINTS / pageSize.height,
	};
	const forwardFits =
		bounds.x + bounds.width + positive.x <= 1 &&
		bounds.y + bounds.height + positive.y <= 1;
	const preferred = forwardFits ? positive : { x: -positive.x, y: -positive.y };
	const delta = {
		x: clamp(preferred.x, -bounds.x, 1 - bounds.x - bounds.width),
		y: clamp(preferred.y, -bounds.y, 1 - bounds.y - bounds.height),
	};
	return moveDuplicate(annotation, id, rotation, delta);
}

function getDisplayBounds(
	annotation: PdfAnnotation,
	page: PdfPageState,
	rotation: PdfPageState["rotation"],
) {
	if (annotation.kind === "ink")
		return getPdfInkBounds(annotation, page, rotation);
	if (annotation.kind !== "highlight")
		return toRotatedBox(annotation, rotation);
	const boxes = annotation.rects.map((rect) => toRotatedBox(rect, rotation));
	if (!boxes.length) return { x: 0, y: 0, width: 0, height: 0 };
	const left = Math.min(...boxes.map((box) => box.x));
	const top = Math.min(...boxes.map((box) => box.y));
	const right = Math.max(...boxes.map((box) => box.x + box.width));
	const bottom = Math.max(...boxes.map((box) => box.y + box.height));
	return { x: left, y: top, width: right - left, height: bottom - top };
}

function moveDuplicate(
	annotation: PdfAnnotation,
	id: string,
	rotation: PdfPageState["rotation"],
	delta: PdfPoint,
): PdfAnnotation {
	if (annotation.kind === "highlight") {
		return {
			...annotation,
			id,
			rects: annotation.rects.map((rect) => moveBox(rect, rotation, delta)),
		};
	}
	if (annotation.kind === "ink") {
		return {
			...annotation,
			id,
			strokes: annotation.strokes.map((stroke) =>
				stroke.map((point) =>
					toUnrotatedPoint(
						addPoint(toRotatedPoint(point, rotation), delta),
						rotation,
					),
				),
			),
		};
	}
	return { ...annotation, ...moveBox(annotation, rotation, delta), id };
}

function moveBox(
	box: PdfBox,
	rotation: PdfPageState["rotation"],
	delta: PdfPoint,
) {
	const rotated = toRotatedBox(box, rotation);
	return toUnrotatedBox(
		{ ...rotated, x: rotated.x + delta.x, y: rotated.y + delta.y },
		rotation,
	);
}

function addPoint(point: PdfPoint, delta: PdfPoint) {
	return { x: point.x + delta.x, y: point.y + delta.y };
}

function clamp(value: number, minimum: number, maximum: number) {
	return Math.max(minimum, Math.min(maximum, value));
}
