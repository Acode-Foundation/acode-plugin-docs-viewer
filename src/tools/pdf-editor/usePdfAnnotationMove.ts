import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { PdfPageState, PdfPoint } from "types/pdf";
import {
	cleanupPdfAnnotationMove,
	createPdfAnnotationMove,
	getPdfAutoScrollSpeed,
	type PdfAnnotationMoveRequest,
	type PdfAnnotationMoveState,
	updatePdfAnnotationMove,
} from "./lib/pdfAnnotationMove";
import { pdfAnnotationPlacementsEqual } from "./lib/pdfAnnotationTransfer";
import type { PdfSessionAction } from "./lib/pdfSessionReducer";

const DRAG_THRESHOLD = 3;

type PointerPhase = "cancel" | "down" | "move" | "up";

export default function usePdfAnnotationMove(
	scroll: RefObject<HTMLDivElement | null>,
	pagesRoot: RefObject<HTMLDivElement | null>,
	pageStates: PdfPageState[],
	dispatch: (action: PdfSessionAction) => void,
	onCurrentPage: (pageId: string) => void,
) {
	const activeMove = useRef<PdfAnnotationMoveState | undefined>(undefined);
	const latestPages = useRef(pageStates);
	latestPages.current = pageStates;

	const cancel = useCallback(() => {
		const current = activeMove.current;
		if (!current) return;
		activeMove.current = undefined;
		cleanupPdfAnnotationMove(current, scroll.current);
	}, [scroll]);

	const start = useCallback(
		(request: PdfAnnotationMoveRequest) => {
			const viewer = scroll.current;
			const root = pagesRoot.current;
			if (!viewer || !root || activeMove.current) return;
			const move = createPdfAnnotationMove(request, viewer, root);
			if (!move) return;
			activeMove.current = move;
			updatePdfAnnotationMove(move, root, latestPages.current);
		},
		[pagesRoot, scroll],
	);

	const updatePointer = useCallback(
		(event: React.PointerEvent<HTMLDivElement>, phase: PointerPhase) => {
			const current = activeMove.current;
			if (!current) return false;
			if (
				phase === "down" &&
				event.pointerType === "touch" &&
				event.pointerId !== current.pointerId
			) {
				cancel();
				return false;
			}
			if (event.pointerId !== current.pointerId) return false;
			if (phase === "cancel") {
				event.stopPropagation();
				cancel();
				return true;
			}
			current.currentPointer = { x: event.clientX, y: event.clientY };
			if (phase === "move") {
				event.preventDefault();
				event.stopPropagation();
				current.moved ||= movedPastThreshold(
					current.startPointer,
					current.currentPointer,
				);
				scheduleMove(
					current,
					scroll.current,
					pagesRoot.current,
					latestPages.current,
				);
				return true;
			}
			if (phase === "up") {
				event.preventDefault();
				event.stopPropagation();
				if (pagesRoot.current)
					updatePdfAnnotationMove(
						current,
						pagesRoot.current,
						latestPages.current,
					);
				activeMove.current = undefined;
				if (
					current.moved &&
					current.transfer &&
					!pdfAnnotationPlacementsEqual(
						current.annotation,
						current.transfer.annotation,
					)
				) {
					dispatch({
						type: "update-annotation",
						annotation: current.transfer.annotation,
					});
					onCurrentPage(current.transfer.annotation.pageId);
				}
				cleanupPdfAnnotationMove(current, scroll.current);
				return true;
			}
			return false;
		},
		[cancel, dispatch, onCurrentPage, pagesRoot, scroll],
	);

	const handleLostPointerCapture = useCallback(
		(event: React.PointerEvent<HTMLDivElement>) => {
			if (activeMove.current?.pointerId === event.pointerId) cancel();
		},
		[cancel],
	);

	useEffect(() => cancel, [cancel]);

	return { handleLostPointerCapture, start, updatePointer };
}

function scheduleMove(
	move: PdfAnnotationMoveState,
	scroll: HTMLDivElement | null,
	pagesRoot: HTMLDivElement | null,
	pages: PdfPageState[],
) {
	if (move.frame !== undefined || !scroll || !pagesRoot) return;
	move.frame = requestAnimationFrame((time) => {
		move.frame = undefined;
		const elapsed = Math.min(50, Math.max(0, time - move.lastFrameTime));
		move.lastFrameTime = time;
		const speed = move.moved
			? getPdfAutoScrollSpeed(
					move.currentPointer.y,
					scroll.getBoundingClientRect(),
				)
			: 0;
		const previousScrollTop = scroll.scrollTop;
		if (speed) scroll.scrollTop += speed * (elapsed / 1000);
		updatePdfAnnotationMove(move, pagesRoot, pages);
		if (speed && scroll.scrollTop !== previousScrollTop)
			scheduleMove(move, scroll, pagesRoot, pages);
	});
}

function movedPastThreshold(start: PdfPoint, current: PdfPoint) {
	return Math.hypot(current.x - start.x, current.y - start.y) >= DRAG_THRESHOLD;
}
