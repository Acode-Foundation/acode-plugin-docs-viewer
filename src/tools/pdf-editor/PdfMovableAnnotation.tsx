import type { PdfAnnotation, PdfBox, PdfPageState } from "types/pdf";
import { getProportionalScale } from "./lib/pdfAnnotationGeometry";
import {
	createPdfAnnotationMoveRequest,
	type PdfAnnotationMoveHandler,
} from "./lib/pdfAnnotationMove";
import { toRotatedBox, toUnrotatedBox } from "./lib/pdfCoordinates";
import { scalePdfTextBox } from "./lib/pdfTextLayout";
import PdfAnnotationController from "./PdfAnnotationController";

type MovablePdfAnnotation = Extract<
	PdfAnnotation,
	{ kind: "image" | "signature" | "text" }
>;

interface PdfMovableAnnotationProps {
	annotation: MovablePdfAnnotation;
	disabled: boolean;
	page: PdfPageState;
	rotation: PdfPageState["rotation"];
	scale: number;
	selected: boolean;
	onSelect: () => void;
	onMoveStart: PdfAnnotationMoveHandler;
	onUpdate: (annotation: MovablePdfAnnotation) => void;
}

const activePointers = new WeakMap<HTMLButtonElement, number>();

export default function PdfMovableAnnotation({
	annotation,
	disabled,
	page,
	rotation,
	scale,
	selected,
	onSelect,
	onMoveStart,
	onUpdate,
}: PdfMovableAnnotationProps) {
	const box = toRotatedBox(annotation, rotation);
	return (
		<PdfAnnotationController
			className={`pdf-annotations__movable pdf-annotations__movable--${annotation.kind} ${selected ? "pdf-annotations__movable--selected" : ""} ${!disabled ? "pdf-annotations__movable--editable" : ""}`}
			resizable={selected && !disabled}
			selected={selected}
			style={{
				left: `${box.x * 100}%`,
				top: `${box.y * 100}%`,
				width: `${box.width * 100}%`,
				height: `${box.height * 100}%`,
				color: annotation.kind === "image" ? undefined : annotation.color,
				fontSize:
					annotation.kind === "text"
						? `${annotation.fontSize * scale}px`
						: undefined,
			}}
			onPointerDown={(event) => {
				event.stopPropagation();
				onSelect();
				if (disabled) return;
				const resizing =
					event.target instanceof HTMLElement &&
					event.target.hasAttribute("data-resize");
				if (resizing)
					startResize(event, annotation, box, rotation, scale, onUpdate);
				else {
					event.preventDefault();
					onMoveStart(createPdfAnnotationMoveRequest(event, annotation, page));
				}
			}}
		>
			{annotation.kind === "signature" || annotation.kind === "image" ? (
				<img
					src={annotation.imageDataUrl}
					alt={
						annotation.kind === "signature"
							? "Placed signature"
							: "Placed image"
					}
					draggable={false}
				/>
			) : (
				<span>{annotation.text}</span>
			)}
		</PdfAnnotationController>
	);
}

function startResize(
	event: React.PointerEvent<HTMLButtonElement>,
	annotation: MovablePdfAnnotation,
	box: PdfBox,
	rotation: PdfPageState["rotation"],
	scale: number,
	onUpdate: (annotation: MovablePdfAnnotation) => void,
) {
	const element = event.currentTarget;
	const parent = element.parentElement;
	if (!parent) return;
	event.preventDefault();
	if (activePointers.has(element)) return;
	const pointerId = event.pointerId;
	const bounds = parent.getBoundingClientRect();
	const start = { x: event.clientX, y: event.clientY };
	const initialStyle = {
		fontSize: element.style.fontSize,
		height: element.style.height,
		transform: element.style.transform,
		width: element.style.width,
	};
	let latest = box;
	let latestFontSize =
		annotation.kind === "text" ? annotation.fontSize : undefined;
	element.setPointerCapture(pointerId);
	activePointers.set(element, pointerId);

	const move = (moveEvent: PointerEvent) => {
		if (moveEvent.pointerId !== pointerId) return;
		moveEvent.preventDefault();
		moveEvent.stopPropagation();
		const x = (moveEvent.clientX - start.x) / bounds.width;
		const y = (moveEvent.clientY - start.y) / bounds.height;
		if (annotation.kind === "text") {
			const desiredFactor = getProportionalScale(
				box,
				bounds,
				moveEvent.clientX - start.x,
				moveEvent.clientY - start.y,
			);
			const scaled = scalePdfTextBox(
				box,
				annotation.fontSize,
				annotation.fontSize * desiredFactor,
			);
			latest = scaled.box;
			latestFontSize = scaled.fontSize;
		} else if (annotation.kind === "image") {
			latest = scaleProportionalBox(
				box,
				getProportionalScale(
					box,
					bounds,
					moveEvent.clientX - start.x,
					moveEvent.clientY - start.y,
				),
			);
		} else {
			latest = {
				...box,
				width: clampSize(box.width + x),
				height: clampSize(box.height + y),
			};
		}
		previewResize(element, latest, latestFontSize, scale);
	};
	const finish = (finishEvent: PointerEvent) => {
		if (finishEvent.pointerId !== pointerId) return;
		finishEvent.preventDefault();
		finishEvent.stopPropagation();
		cleanup();
		if (!boxesEqual(box, latest)) {
			const nextBox = toUnrotatedBox(latest, rotation);
			onUpdate(
				annotation.kind === "text" && latestFontSize !== undefined
					? { ...annotation, ...nextBox, fontSize: latestFontSize }
					: { ...annotation, ...nextBox },
			);
		}
	};
	const cancel = (cancelEvent: PointerEvent) => {
		if (cancelEvent.pointerId !== pointerId) return;
		cancelEvent.stopPropagation();
		cleanup();
	};
	const cleanup = () => {
		element.removeEventListener("pointermove", move);
		element.removeEventListener("pointerup", finish);
		element.removeEventListener("pointercancel", cancel);
		element.removeEventListener("lostpointercapture", cancel);
		element.style.fontSize = initialStyle.fontSize;
		element.style.height = initialStyle.height;
		element.style.transform = initialStyle.transform;
		element.style.width = initialStyle.width;
		activePointers.delete(element);
		if (element.hasPointerCapture(pointerId))
			element.releasePointerCapture(pointerId);
	};
	element.addEventListener("pointermove", move);
	element.addEventListener("pointerup", finish);
	element.addEventListener("pointercancel", cancel);
	element.addEventListener("lostpointercapture", cancel);
}

function clampSize(value: number) {
	return Math.max(0.04, Math.min(1, value));
}

function scaleProportionalBox(box: PdfBox, desiredFactor: number): PdfBox {
	const maximumFactor = Math.min(
		box.width ? (1 - box.x) / box.width : 1,
		box.height ? (1 - box.y) / box.height : 1,
	);
	const minimumFactor = Math.min(
		maximumFactor,
		Math.max(0.04 / box.width, 0.04 / box.height),
	);
	const factor = Math.max(
		minimumFactor,
		Math.min(maximumFactor, desiredFactor),
	);
	return {
		...box,
		height: box.height * factor,
		width: box.width * factor,
	};
}

function previewResize(
	element: HTMLButtonElement,
	box: PdfBox,
	fontSize: number | undefined,
	scale: number,
) {
	element.style.transform = "";
	element.style.width = `${box.width * 100}%`;
	element.style.height = `${box.height * 100}%`;
	if (fontSize !== undefined) element.style.fontSize = `${fontSize * scale}px`;
}

function boxesEqual(first: PdfBox, second: PdfBox) {
	return (
		first.x === second.x &&
		first.y === second.y &&
		first.width === second.width &&
		first.height === second.height
	);
}
