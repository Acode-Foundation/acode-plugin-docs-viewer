import { useRef } from "react";
import type { PdfAnnotation, PdfPageState } from "types/pdf";
import { toRotatedBox, toRotatedPoint } from "./lib/pdfCoordinates";
import { getPdfInkHitBounds, getPdfInkWidth } from "./lib/pdfInk";
import {
	createPdfTapIntent,
	isCompletedPdfTap,
	type PdfTapIntent,
	updatePdfTapIntent,
} from "./lib/pdfTapIntent";

interface PdfVectorAnnotationProps {
	annotation: PdfAnnotation;
	controlled: boolean;
	page: PdfPageState;
	rotation: PdfPageState["rotation"];
	scale: number;
	selectable: boolean;
	selected: boolean;
	onSelect: () => void;
}

export default function PdfVectorAnnotation({
	annotation,
	controlled,
	page,
	rotation,
	scale,
	selectable,
	selected,
	onSelect,
}: PdfVectorAnnotationProps) {
	const tap = useRef<PdfTapIntent | undefined>(undefined);
	if (annotation.kind !== "highlight" && annotation.kind !== "ink") return null;
	if (annotation.kind === "ink" && controlled) return null;
	const sketchHitBox =
		annotation.kind === "ink"
			? getPdfInkHitBounds(annotation, page, rotation, scale)
			: undefined;
	return (
		<g
			data-pdf-annotation
			className={
				selected && annotation.kind === "highlight"
					? "pdf-annotations__selected"
					: undefined
			}
			onPointerDown={startTap}
			onPointerMove={moveTap}
			onPointerUp={finishTap}
			onPointerCancel={cancelTap}
			onLostPointerCapture={cancelTap}
		>
			{annotation.kind === "highlight" ? (
				annotation.rects.map((rect) => {
					const box = toRotatedBox(rect, rotation);
					return (
						<rect
							key={`${rect.x}-${rect.y}-${rect.width}-${rect.height}`}
							x={box.x}
							y={box.y}
							width={box.width}
							height={box.height}
							fill={annotation.color}
							fillOpacity={annotation.opacity}
						/>
					);
				})
			) : (
				<>
					{sketchHitBox ? (
						<rect
							className="pdf-annotations__sketch-hit"
							x={sketchHitBox.x}
							y={sketchHitBox.y}
							width={sketchHitBox.width}
							height={sketchHitBox.height}
						/>
					) : null}
					{annotation.strokes.map((stroke) => {
						const width = getPdfInkWidth(annotation);
						const points = stroke
							.map((point) => toRotatedPoint(point, rotation))
							.map((point) => `${point.x},${point.y}`)
							.join(" ");
						return (
							<polyline
								key={`${annotation.id}-${points}`}
								className="pdf-annotations__ink"
								points={points}
								stroke={annotation.color}
								strokeWidth={width * scale}
								vectorEffect="non-scaling-stroke"
							/>
						);
					})}
				</>
			)}
		</g>
	);

	function startTap(event: React.PointerEvent<SVGGElement>) {
		if (!selectable) return;
		if (tap.current && tap.current.pointerId !== event.pointerId) {
			completeTap(event.currentTarget);
			return;
		}
		const scroll = event.currentTarget.closest<HTMLElement>(
			".pdf-viewer__scroll",
		);
		const nextTap = createPdfTapIntent(event, scroll);
		if (!nextTap) {
			completeTap(event.currentTarget);
			return;
		}
		tap.current = nextTap;
		event.currentTarget.setPointerCapture(event.pointerId);
	}

	function moveTap(event: React.PointerEvent<SVGGElement>) {
		const current = tap.current;
		if (!current) return;
		updatePdfTapIntent(current, event);
	}

	function finishTap(event: React.PointerEvent<SVGGElement>) {
		const current = tap.current;
		if (!current || current.pointerId !== event.pointerId) return;
		completeTap(event.currentTarget);
		if (isCompletedPdfTap(current, event)) onSelect();
	}

	function cancelTap(event: React.PointerEvent<SVGGElement>) {
		if (tap.current?.pointerId !== event.pointerId) return;
		completeTap(event.currentTarget);
	}

	function completeTap(element: SVGGElement) {
		const current = tap.current;
		tap.current = undefined;
		if (current && element.hasPointerCapture(current.pointerId))
			element.releasePointerCapture(current.pointerId);
	}
}
