import { useEffect, useRef, useState } from "react";
import type {
	PdfAnnotation,
	PdfInkAnnotation,
	PdfPageState,
	PdfPoint,
	PdfTextPlacement,
} from "types/pdf";
import type { PdfAnnotationDefaults } from "./lib/pdfAnnotationDefaults";
import type { PdfAnnotationMoveHandler } from "./lib/pdfAnnotationMove";
import { toUnrotatedBox, toUnrotatedPoint } from "./lib/pdfCoordinates";
import {
	createAnnotationId,
	type PdfSessionAction,
} from "./lib/pdfSessionReducer";
import PdfMovableAnnotation from "./PdfMovableAnnotation";
import PdfSketchController from "./PdfSketchController";
import PdfVectorAnnotation from "./PdfVectorAnnotation";
import type { PdfNavigationGesture } from "./usePdfZoomController";

interface PdfInkDraft {
	navigationSessionId: number;
	pointerId: number;
	points: PdfPoint[];
}

interface PdfAnnotationLayerProps {
	activeTool: "select" | "highlight" | "pen" | "text" | "signature";
	annotations: PdfAnnotation[];
	disabled: boolean;
	inkDefaults: PdfAnnotationDefaults["ink"];
	page: PdfPageState;
	rotation: PdfPageState["rotation"];
	scale: number;
	navigationGesture: PdfNavigationGesture;
	selectedAnnotationId?: string;
	dispatch: (action: PdfSessionAction) => void;
	getNavigationGesture: () => PdfNavigationGesture;
	onRequestText: (placement: PdfTextPlacement) => void;
	onMoveStart: PdfAnnotationMoveHandler;
}

export default function PdfAnnotationLayer({
	activeTool,
	annotations,
	disabled,
	inkDefaults,
	page,
	rotation,
	scale,
	navigationGesture,
	selectedAnnotationId,
	dispatch,
	getNavigationGesture,
	onRequestText,
	onMoveStart,
}: PdfAnnotationLayerProps) {
	const [draft, setDraft] = useState<PdfInkDraft>();
	const draftRef = useRef<PdfInkDraft | undefined>(undefined);
	const canDraw = !disabled && activeTool === "pen";
	const canAddText = !disabled && activeTool === "text";
	const selectedSketch =
		!disabled && activeTool === "select"
			? annotations.find(
					(annotation): annotation is PdfInkAnnotation =>
						annotation.kind === "ink" && annotation.id === selectedAnnotationId,
				)
			: undefined;

	useEffect(() => {
		if (!navigationGesture.active) return;
		draftRef.current = undefined;
		setDraft(undefined);
	}, [navigationGesture]);

	return (
		<div
			className={`pdf-annotations pdf-annotations--${activeTool}`}
			onClick={(event) => {
				if (!canAddText || event.target !== event.currentTarget) return;
				event.preventDefault();
				requestText(readPoint(event, event.currentTarget));
			}}
			onPointerDown={(event) => {
				if (!canDraw) return;
				const gesture = getNavigationGesture();
				if (gesture.active) {
					clearDraft();
					return;
				}
				if (draftRef.current) return;
				event.preventDefault();
				event.currentTarget.setPointerCapture(event.pointerId);
				const nextDraft = {
					navigationSessionId: gesture.sessionId,
					pointerId: event.pointerId,
					points: [readPoint(event, event.currentTarget)],
				};
				draftRef.current = nextDraft;
				setDraft(nextDraft);
			}}
			onPointerMove={(event) => {
				const current = draftRef.current;
				if (!canDraw || !current || current.pointerId !== event.pointerId)
					return;
				if (draftWasCancelled(current, getNavigationGesture())) {
					clearDraft();
					return;
				}
				event.preventDefault();
				const point = readPoint(event, event.currentTarget);
				const nextDraft = { ...current, points: [...current.points, point] };
				draftRef.current = nextDraft;
				setDraft(nextDraft);
			}}
			onPointerUp={(event) => {
				const current = draftRef.current;
				if (!canDraw || !current || current.pointerId !== event.pointerId)
					return;
				event.preventDefault();
				const cancelled = draftWasCancelled(current, getNavigationGesture());
				clearDraft();
				if (cancelled || current.points.length < 2) return;
				dispatch({
					type: "append-ink-stroke",
					annotationId: createAnnotationId(),
					pageId: page.id,
					color: inkDefaults.color,
					points: current.points.map((point) =>
						toUnrotatedPoint(point, rotation),
					),
					width: inkDefaults.width,
				});
			}}
			onPointerCancel={(event) => clearDraft(event.pointerId)}
			onLostPointerCapture={(event) => clearDraft(event.pointerId)}
		>
			<svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
				{annotations.map((annotation) => (
					<PdfVectorAnnotation
						key={annotation.id}
						annotation={annotation}
						controlled={annotation.id === selectedSketch?.id}
						page={page}
						rotation={rotation}
						scale={scale}
						selectable={!disabled && activeTool === "select"}
						selected={annotation.id === selectedAnnotationId}
						onSelect={() =>
							dispatch({
								type: "select-annotation",
								annotationId: annotation.id,
							})
						}
					/>
				))}
				{draft && draft.points.length > 1 ? (
					<polyline
						className="pdf-annotations__ink"
						points={draft.points
							.map((point) => `${point.x},${point.y}`)
							.join(" ")}
						stroke={inkDefaults.color}
						strokeWidth={inkDefaults.width * scale}
						vectorEffect="non-scaling-stroke"
					/>
				) : null}
			</svg>
			{selectedSketch ? (
				<PdfSketchController
					annotation={selectedSketch}
					page={page}
					rotation={rotation}
					scale={scale}
					onMoveStart={onMoveStart}
					onUpdate={(annotation) =>
						dispatch({ type: "update-annotation", annotation })
					}
				/>
			) : null}
			{annotations
				.filter(
					(annotation) =>
						annotation.kind === "text" ||
						annotation.kind === "signature" ||
						annotation.kind === "image",
				)
				.map((annotation) => (
					<PdfMovableAnnotation
						key={annotation.id}
						annotation={annotation}
						disabled={disabled || activeTool !== "select"}
						page={page}
						rotation={rotation}
						scale={scale}
						selected={annotation.id === selectedAnnotationId}
						onSelect={() =>
							dispatch({
								type: "select-annotation",
								annotationId: annotation.id,
							})
						}
						onMoveStart={onMoveStart}
						onUpdate={(next) =>
							dispatch({ type: "update-annotation", annotation: next })
						}
					/>
				))}
		</div>
	);

	function requestText(point: PdfPoint) {
		onRequestText({ pageId: page.id, point, rotation });
	}

	function clearDraft(pointerId?: number) {
		if (pointerId !== undefined && draftRef.current?.pointerId !== pointerId)
			return;
		draftRef.current = undefined;
		setDraft(undefined);
	}
}

function draftWasCancelled(draft: PdfInkDraft, gesture: PdfNavigationGesture) {
	return gesture.active || gesture.sessionId !== draft.navigationSessionId;
}

export function createHighlightBoxes(
	container: HTMLElement,
	rotation: PdfPageState["rotation"],
) {
	const selection =
		(
			container.getRootNode() as ShadowRoot & {
				getSelection?: () => Selection | null;
			}
		).getSelection?.() ?? window.getSelection();
	if (
		!selection?.rangeCount ||
		selection.isCollapsed ||
		!container.contains(selection.anchorNode) ||
		!container.contains(selection.focusNode)
	)
		return [];
	const bounds = container.getBoundingClientRect();
	const boxes = Array.from(selection.getRangeAt(0).getClientRects())
		.filter((rect) => rect.width > 1 && rect.height > 1)
		.map((rect) => ({
			x: clamp((rect.left - bounds.left) / bounds.width),
			y: clamp((rect.top - bounds.top) / bounds.height),
			width: clamp(rect.width / bounds.width),
			height: clamp(rect.height / bounds.height),
		}))
		.filter((box) => box.x < 1 && box.y < 1)
		.map((box) => toUnrotatedBox(box, rotation));
	selection.removeAllRanges();
	return boxes;
}

function readPoint(
	event: Pick<React.PointerEvent | React.MouseEvent, "clientX" | "clientY">,
	element: HTMLElement,
) {
	const bounds = element.getBoundingClientRect();
	return {
		x: clamp((event.clientX - bounds.left) / bounds.width),
		y: clamp((event.clientY - bounds.top) / bounds.height),
	};
}

function clamp(value: number, maximum = 1) {
	return Math.max(0, Math.min(maximum, value));
}
