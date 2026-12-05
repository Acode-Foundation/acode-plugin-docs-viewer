import type {
	PDFDocumentProxy,
	RenderTask,
} from "pdfjs-dist/types/src/display/api";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PdfAnnotation, PdfPageState, PdfTextPlacement } from "types/pdf";
import type { PdfAnnotationDefaults } from "./lib/pdfAnnotationDefaults";
import type { PdfAnnotationMoveHandler } from "./lib/pdfAnnotationMove";
import observePdfRender from "./lib/pdfRender";
import {
	createAnnotationId,
	type PdfSessionAction,
} from "./lib/pdfSessionReducer";
import { PDF_EMPTY_HIGHLIGHT_HINT } from "./lib/pdfToolHints";
import PdfAnnotationLayer, { createHighlightBoxes } from "./PdfAnnotationLayer";
import type { PdfNavigationGesture } from "./usePdfZoomController";

interface PdfPageProps {
	activeTool: "select" | "highlight" | "pen" | "text" | "signature";
	annotationDefaults: PdfAnnotationDefaults;
	annotations: PdfAnnotation[];
	availableWidth: number;
	disabled: boolean;
	document?: PDFDocumentProxy;
	page: PdfPageState;
	pageNumber: number;
	navigationGesture: PdfNavigationGesture;
	selectedAnnotationId?: string;
	zoom: number;
	dispatch: (action: PdfSessionAction) => void;
	getNavigationGesture: () => PdfNavigationGesture;
	onCurrent: (pageId: string) => void;
	onRequestText: (placement: PdfTextPlacement) => void;
	onMoveStart: PdfAnnotationMoveHandler;
	onToolHint: (message: string, duration?: number) => void;
}

interface PdfRenderSlot {
	canvas: HTMLCanvasElement;
	root: HTMLDivElement;
	text: HTMLDivElement;
}

export default function PdfPage({
	activeTool,
	annotationDefaults,
	annotations,
	availableWidth,
	disabled,
	document,
	page,
	pageNumber,
	navigationGesture,
	selectedAnnotationId,
	zoom,
	dispatch,
	getNavigationGesture,
	onCurrent,
	onRequestText,
	onMoveStart,
	onToolHint,
}: PdfPageProps) {
	const element = useRef<HTMLElement>(null);
	const firstCanvas = useRef<HTMLCanvasElement>(null);
	const firstRenderLayer = useRef<HTMLDivElement>(null);
	const firstTextLayer = useRef<HTMLDivElement>(null);
	const secondCanvas = useRef<HTMLCanvasElement>(null);
	const secondRenderLayer = useRef<HTMLDivElement>(null);
	const secondTextLayer = useRef<HTMLDivElement>(null);
	const activeRenderLayer = useRef<0 | 1>(0);
	const renderGeneration = useRef(0);
	const [nearby, setNearby] = useState(false);
	const [loadedSourceRotation, setLoadedSourceRotation] =
		useState<PdfPageState["rotation"]>(0);
	const sourceRotation = page.sourceRotation ?? loadedSourceRotation;
	const rotation = ((sourceRotation + page.rotation) %
		360) as PdfPageState["rotation"];
	const baseSize = useMemo(() => getBaseSize(page, rotation), [page, rotation]);
	const scale = Math.max(
		0.05,
		(availableWidth / baseSize.width) * (zoom / 100),
	);
	const displaySize = {
		width: Math.round(baseSize.width * scale),
		height: Math.round(baseSize.height * scale),
	};

	useEffect(() => {
		const target = element.current;
		if (!target) return;
		const observer = new IntersectionObserver(
			([entry]) => {
				setNearby(entry.isIntersecting);
				if (entry.intersectionRatio >= 0.4) onCurrent(page.id);
			},
			{ rootMargin: "100% 0px", threshold: [0, 0.4] },
		);
		observer.observe(target);
		return () => observer.disconnect();
	}, [onCurrent, page.id]);

	useEffect(() => {
		const renderSlots = createPdfRenderSlots(
			firstCanvas.current,
			firstRenderLayer.current,
			firstTextLayer.current,
			secondCanvas.current,
			secondRenderLayer.current,
			secondTextLayer.current,
		);
		if (!document || !nearby || !renderSlots) return;
		const generation = renderGeneration.current + 1;
		renderGeneration.current = generation;
		const stagingIndex = activeRenderLayer.current === 0 ? 1 : 0;
		const staging = renderSlots[stagingIndex];
		const previous = renderSlots[activeRenderLayer.current];
		let disposed = false;
		let activated = false;
		let renderTask: RenderTask | undefined;
		let renderedText:
			| { cancel: () => void; render: () => Promise<void> }
			| undefined;
		let releaseFrame: number | undefined;
		let swapFrame: number | undefined;
		preparePdfRenderSlot(staging);
		document
			.getPage(page.sourceIndex + 1)
			.then(async (sourcePage) => {
				if (disposed || generation !== renderGeneration.current) return;
				setLoadedSourceRotation(sourcePage.rotate as PdfPageState["rotation"]);
				const effectiveRotation = (sourcePage.rotate + page.rotation) % 360;
				const viewport = sourcePage.getViewport({
					scale,
					rotation: effectiveRotation,
				});
				const ratio = Math.min(2, window.devicePixelRatio || 1);
				staging.canvas.width = Math.ceil(viewport.width * ratio);
				staging.canvas.height = Math.ceil(viewport.height * ratio);
				const context = staging.canvas.getContext("2d", { alpha: false });
				if (!context) return;
				renderTask = sourcePage.render({
					canvas: staging.canvas,
					canvasContext: context,
					transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
					viewport,
				});
				const renderOutcome = observePdfRender(renderTask.promise);
				const content = await sourcePage.getTextContent();
				if (disposed) return;
				const { TextLayer } = await import("pdfjs-dist/legacy/build/pdf.mjs");
				renderedText = new TextLayer({
					container: staging.text,
					textContentSource: content,
					viewport,
				});
				const [outcome] = await Promise.all([
					renderOutcome,
					renderedText.render(),
				]);
				if (outcome.status === "failed") throw outcome.error;
				if (disposed || generation !== renderGeneration.current) return;
				swapFrame = window.requestAnimationFrame(() => {
					if (disposed || generation !== renderGeneration.current) return;
					activatePdfRenderSlot(staging, previous);
					activeRenderLayer.current = stagingIndex;
					activated = true;
					releaseFrame = window.requestAnimationFrame(() =>
						releasePdfRenderSlot(previous),
					);
				});
			})
			.catch((error) => {
				if (!disposed && error?.name !== "RenderingCancelledException")
					console.error(error);
			});
		return () => {
			disposed = true;
			renderTask?.cancel();
			renderedText?.cancel();
			if (swapFrame !== undefined) window.cancelAnimationFrame(swapFrame);
			if (releaseFrame !== undefined) {
				window.cancelAnimationFrame(releaseFrame);
				releasePdfRenderSlot(previous);
			}
			if (!activated) releasePdfRenderSlot(staging);
		};
	}, [document, nearby, page.rotation, page.sourceIndex, scale]);

	useEffect(() => {
		if (nearby) return;
		releasePdfRenderLayers(
			firstCanvas.current,
			firstTextLayer.current,
			secondCanvas.current,
			secondTextLayer.current,
		);
	}, [nearby]);

	useEffect(
		() => () =>
			releasePdfRenderLayers(
				firstCanvas.current,
				firstTextLayer.current,
				secondCanvas.current,
				secondTextLayer.current,
			),
		[],
	);

	return (
		<article
			ref={element}
			className="pdf-page"
			data-page-id={page.id}
			style={{ width: displaySize.width, height: displaySize.height }}
			onPointerUp={() => {
				if (disabled || activeTool !== "highlight" || !element.current) return;
				const rects = createHighlightBoxes(element.current, rotation);
				if (!rects.length) {
					onToolHint(PDF_EMPTY_HIGHLIGHT_HINT, 4200);
					return;
				}
				dispatch({
					type: "add-annotation",
					annotation: {
						id: createAnnotationId(),
						kind: "highlight",
						pageId: page.id,
						color: annotationDefaults.highlight.color,
						opacity: 0.35,
						rects,
					},
				});
			}}
		>
			<span className="pdf-page__number">{pageNumber}</span>
			<div
				ref={firstRenderLayer}
				className="pdf-page__render-layer"
				data-active=""
			>
				<canvas ref={firstCanvas} />
				<div ref={firstTextLayer} className="textLayer pdf-page__text" />
			</div>
			<div ref={secondRenderLayer} className="pdf-page__render-layer">
				<canvas ref={secondCanvas} />
				<div ref={secondTextLayer} className="textLayer pdf-page__text" />
			</div>
			{nearby ? (
				<PdfAnnotationLayer
					activeTool={activeTool}
					annotations={annotations}
					disabled={disabled}
					inkDefaults={annotationDefaults.ink}
					page={page}
					rotation={rotation}
					scale={scale}
					navigationGesture={navigationGesture}
					selectedAnnotationId={selectedAnnotationId}
					dispatch={dispatch}
					getNavigationGesture={getNavigationGesture}
					onMoveStart={onMoveStart}
					onRequestText={onRequestText}
				/>
			) : null}
		</article>
	);
}

function getBaseSize(page: PdfPageState, rotation: PdfPageState["rotation"]) {
	return rotation % 180
		? { width: page.height, height: page.width }
		: { width: page.width, height: page.height };
}

function createPdfRenderSlots(
	firstCanvas: HTMLCanvasElement | null,
	firstRoot: HTMLDivElement | null,
	firstText: HTMLDivElement | null,
	secondCanvas: HTMLCanvasElement | null,
	secondRoot: HTMLDivElement | null,
	secondText: HTMLDivElement | null,
) {
	if (
		!firstCanvas ||
		!firstRoot ||
		!firstText ||
		!secondCanvas ||
		!secondRoot ||
		!secondText
	)
		return;
	return [
		{ canvas: firstCanvas, root: firstRoot, text: firstText },
		{ canvas: secondCanvas, root: secondRoot, text: secondText },
	] as const;
}

function preparePdfRenderSlot(slot: PdfRenderSlot) {
	releasePdfRenderSlot(slot);
	delete slot.root.dataset.active;
}

function activatePdfRenderSlot(
	staging: PdfRenderSlot,
	previous: PdfRenderSlot,
) {
	delete previous.root.dataset.active;
	staging.root.dataset.active = "";
}

function releasePdfRenderSlot(slot: PdfRenderSlot) {
	slot.canvas.width = 0;
	slot.canvas.height = 0;
	slot.text.replaceChildren();
}

function releasePdfRenderLayers(
	firstCanvas: HTMLCanvasElement | null,
	firstText: HTMLDivElement | null,
	secondCanvas: HTMLCanvasElement | null,
	secondText: HTMLDivElement | null,
) {
	if (firstCanvas) {
		firstCanvas.width = 0;
		firstCanvas.height = 0;
	}
	if (secondCanvas) {
		secondCanvas.width = 0;
		secondCanvas.height = 0;
	}
	firstText?.replaceChildren();
	secondText?.replaceChildren();
}
