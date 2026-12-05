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

export type PdfTransferableAnnotation = Extract<
	PdfAnnotation,
	{ kind: "image" | "ink" | "signature" | "text" }
>;

export interface PdfAnnotationTransfer {
	annotation: PdfTransferableAnnotation;
	displayBox: PdfBox;
	scale: number;
}

interface PdfAnnotationTransferOptions {
	annotation: PdfTransferableAnnotation;
	grabOffset: PdfPoint;
	pointer: PdfPoint;
	sourcePage: PdfPageState;
	sourcePointer?: PdfPoint;
	targetPage: PdfPageState;
}

export default function transferPdfAnnotation({
	annotation,
	grabOffset,
	pointer,
	sourcePage,
	sourcePointer,
	targetPage,
}: PdfAnnotationTransferOptions): PdfAnnotationTransfer {
	const sourceRotation = getPdfPageRotation(sourcePage);
	const targetRotation = getPdfPageRotation(targetPage);
	const sourcePageSize = getRotatedPageSize(sourcePage, sourceRotation);
	const targetPageSize = getRotatedPageSize(targetPage, targetRotation);
	const sourceBox = getAnnotationDisplayBox(
		annotation,
		sourcePage,
		sourceRotation,
	);
	const physicalSize = {
		width: sourceBox.width * sourcePageSize.width,
		height: sourceBox.height * sourcePageSize.height,
	};
	const scale = Math.min(
		1,
		physicalSize.width ? targetPageSize.width / physicalSize.width : 1,
		physicalSize.height ? targetPageSize.height / physicalSize.height : 1,
	);
	const targetSize = {
		width: (physicalSize.width * scale) / targetPageSize.width,
		height: (physicalSize.height * scale) / targetPageSize.height,
	};
	const samePagePointer =
		sourcePage.id === targetPage.id ? sourcePointer : undefined;
	const desiredPosition = samePagePointer
		? {
				x: sourceBox.x + pointer.x - samePagePointer.x,
				y: sourceBox.y + pointer.y - samePagePointer.y,
			}
		: {
				x: pointer.x - grabOffset.x * targetSize.width,
				y: pointer.y - grabOffset.y * targetSize.height,
			};
	const displayBox = {
		x: clamp(desiredPosition.x, 0, 1 - targetSize.width),
		y: clamp(desiredPosition.y, 0, 1 - targetSize.height),
		...targetSize,
	};
	return {
		annotation: transferAnnotation(
			annotation,
			sourcePage,
			targetPage,
			sourceBox,
			displayBox,
			scale,
		),
		displayBox,
		scale,
	};
}

export function getAnnotationDisplayBox(
	annotation: PdfTransferableAnnotation,
	page: PdfPageState,
	rotation = getPdfPageRotation(page),
) {
	return annotation.kind === "ink"
		? getPdfInkBounds(annotation, page, rotation)
		: toRotatedBox(annotation, rotation);
}

export function pdfAnnotationPlacementsEqual(
	first: PdfTransferableAnnotation,
	second: PdfTransferableAnnotation,
) {
	if (first.kind !== second.kind || first.pageId !== second.pageId)
		return false;
	if (first.kind === "ink" && second.kind === "ink")
		return (
			close(first.strokeScale, second.strokeScale) &&
			first.strokes.length === second.strokes.length &&
			first.strokes.every(
				(stroke, index) =>
					stroke.length === second.strokes[index]?.length &&
					stroke.every(
						(point, pointIndex) =>
							close(point.x, second.strokes[index][pointIndex].x) &&
							close(point.y, second.strokes[index][pointIndex].y),
					),
			)
		);
	if (first.kind === "text" && second.kind === "text")
		return boxesEqual(first, second) && close(first.fontSize, second.fontSize);
	if (first.kind === "signature" && second.kind === "signature")
		return boxesEqual(first, second);
	return first.kind === "image" && second.kind === "image"
		? boxesEqual(first, second)
		: false;
}

function transferAnnotation(
	annotation: PdfTransferableAnnotation,
	sourcePage: PdfPageState,
	targetPage: PdfPageState,
	sourceBox: PdfBox,
	targetBox: PdfBox,
	scale: number,
): PdfTransferableAnnotation {
	if (annotation.kind !== "ink") {
		const box = toUnrotatedBox(targetBox, getPdfPageRotation(targetPage));
		return annotation.kind === "text"
			? {
					...annotation,
					...box,
					fontSize: annotation.fontSize * scale,
					pageId: targetPage.id,
				}
			: { ...annotation, ...box, pageId: targetPage.id };
	}
	const sourceRotation = getPdfPageRotation(sourcePage);
	const targetRotation = getPdfPageRotation(targetPage);
	const sourcePageSize = getRotatedPageSize(sourcePage, sourceRotation);
	const targetPageSize = getRotatedPageSize(targetPage, targetRotation);
	const sourceOrigin = {
		x: sourceBox.x * sourcePageSize.width,
		y: sourceBox.y * sourcePageSize.height,
	};
	const targetOrigin = {
		x: targetBox.x * targetPageSize.width,
		y: targetBox.y * targetPageSize.height,
	};
	return {
		...annotation,
		pageId: targetPage.id,
		strokeScale: annotation.strokeScale * scale,
		strokes: annotation.strokes.map((stroke) =>
			stroke.map((point) => {
				const rotated = toRotatedPoint(point, sourceRotation);
				return toUnrotatedPoint(
					{
						x:
							(targetOrigin.x +
								(rotated.x * sourcePageSize.width - sourceOrigin.x) * scale) /
							targetPageSize.width,
						y:
							(targetOrigin.y +
								(rotated.y * sourcePageSize.height - sourceOrigin.y) * scale) /
							targetPageSize.height,
					},
					targetRotation,
				);
			}),
		),
	};
}

function clamp(value: number, minimum: number, maximum: number) {
	return Math.max(minimum, Math.min(maximum, value));
}

function boxesEqual(first: PdfBox, second: PdfBox) {
	return (
		close(first.x, second.x) &&
		close(first.y, second.y) &&
		close(first.width, second.width) &&
		close(first.height, second.height)
	);
}

function close(first: number, second: number) {
	return Math.abs(first - second) < 0.000001;
}
