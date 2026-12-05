import { useRef, useState } from "react";
import type {
	PdfBox,
	PdfInkAnnotation,
	PdfPageState,
	PdfPoint,
} from "types/pdf";
import { getProportionalScale } from "./lib/pdfAnnotationGeometry";
import {
	createPdfAnnotationMoveRequest,
	type PdfAnnotationMoveHandler,
} from "./lib/pdfAnnotationMove";
import { toRotatedPoint } from "./lib/pdfCoordinates";
import { getPdfInkBounds, getPdfInkWidth, resizePdfInk } from "./lib/pdfInk";
import PdfAnnotationController from "./PdfAnnotationController";

const DRAG_THRESHOLD = 3;

interface PdfSketchControllerProps {
	annotation: PdfInkAnnotation;
	page: PdfPageState;
	rotation: PdfPageState["rotation"];
	scale: number;
	onMoveStart: PdfAnnotationMoveHandler;
	onUpdate: (annotation: PdfInkAnnotation) => void;
}

interface PdfSketchGesture {
	box: PdfBox;
	bounds: DOMRect;
	latest: PdfInkAnnotation;
	original: PdfInkAnnotation;
	pointerId: number;
	start: PdfPoint;
}

export default function PdfSketchController({
	annotation,
	page,
	rotation,
	scale,
	onMoveStart,
	onUpdate,
}: PdfSketchControllerProps) {
	const gesture = useRef<PdfSketchGesture | undefined>(undefined);
	const [preview, setPreview] = useState<PdfInkAnnotation>();
	const displayed = preview ?? annotation;
	const box = getPdfInkBounds(displayed, page, rotation);

	return (
		<PdfAnnotationController
			aria-label="Selected sketch"
			className="pdf-annotations__sketch-controller"
			resizable
			selected
			style={{
				left: `${box.x * 100}%`,
				top: `${box.y * 100}%`,
				width: `${box.width * 100}%`,
				height: `${box.height * 100}%`,
			}}
			onPointerDown={startGesture}
			onPointerMove={moveGesture}
			onPointerUp={finishGesture}
			onPointerCancel={cancelGesture}
			onLostPointerCapture={cancelGesture}
		>
			<svg
				viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
				preserveAspectRatio="none"
				aria-hidden="true"
			>
				{displayed.strokes.map((stroke) => {
					const points = stroke
						.map((point) => toRotatedPoint(point, rotation))
						.map((point) => `${point.x},${point.y}`)
						.join(" ");
					return (
						<polyline
							key={`${displayed.id}-${points}`}
							className="pdf-annotations__ink"
							points={points}
							stroke={displayed.color}
							strokeWidth={getPdfInkWidth(displayed) * scale}
							vectorEffect="non-scaling-stroke"
						/>
					);
				})}
			</svg>
		</PdfAnnotationController>
	);

	function startGesture(event: React.PointerEvent<HTMLButtonElement>) {
		if (gesture.current) {
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		if (event.isPrimary === false || event.button > 0) return;
		const parent = event.currentTarget.parentElement;
		if (!parent) return;
		event.preventDefault();
		event.stopPropagation();
		const resizing =
			event.target instanceof HTMLElement &&
			event.target.hasAttribute("data-resize");
		if (!resizing) {
			onMoveStart(createPdfAnnotationMoveRequest(event, annotation, page));
			return;
		}
		const pointerId = event.pointerId;
		event.currentTarget.setPointerCapture(pointerId);
		gesture.current = {
			box: getPdfInkBounds(annotation, page, rotation),
			bounds: parent.getBoundingClientRect(),
			latest: annotation,
			original: annotation,
			pointerId,
			start: { x: event.clientX, y: event.clientY },
		};
	}

	function moveGesture(event: React.PointerEvent<HTMLButtonElement>) {
		const current = gesture.current;
		if (!current) return;
		if (current.pointerId !== event.pointerId) {
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const deltaX = event.clientX - current.start.x;
		const deltaY = event.clientY - current.start.y;
		if (Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD) return;
		current.latest = resizePdfInk(
			current.original,
			page,
			rotation,
			getProportionalScale(current.box, current.bounds, deltaX, deltaY),
		);
		setPreview(current.latest);
	}

	function finishGesture(event: React.PointerEvent<HTMLButtonElement>) {
		const current = gesture.current;
		if (!current) return;
		if (current.pointerId !== event.pointerId) {
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		completeGesture(event.currentTarget, current.pointerId);
		if (current.latest !== current.original) onUpdate(current.latest);
	}

	function cancelGesture(event: React.PointerEvent<HTMLButtonElement>) {
		const current = gesture.current;
		if (!current) return;
		if (current.pointerId !== event.pointerId) {
			event.stopPropagation();
			return;
		}
		event.stopPropagation();
		completeGesture(event.currentTarget, current.pointerId);
	}

	function completeGesture(element: HTMLButtonElement, pointerId: number) {
		gesture.current = undefined;
		setPreview(undefined);
		if (element.hasPointerCapture(pointerId))
			element.releasePointerCapture(pointerId);
	}
}
