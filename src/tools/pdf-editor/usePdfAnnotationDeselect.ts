import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { PdfSessionAction } from "./lib/pdfSessionReducer";
import {
	createPdfTapIntent,
	isCompletedPdfTap,
	isPdfAnnotationTarget,
	type PdfTapIntent,
	updatePdfTapIntent,
} from "./lib/pdfTapIntent";

type PointerPhase = "cancel" | "down" | "move" | "up";

export default function usePdfAnnotationDeselect(
	scroll: RefObject<HTMLDivElement | null>,
	enabled: boolean,
	dispatch: (action: PdfSessionAction) => void,
) {
	const tap = useRef<PdfTapIntent | undefined>(undefined);

	const updatePointer = useCallback(
		(event: React.PointerEvent<HTMLDivElement>, phase: PointerPhase) => {
			if (!enabled) {
				tap.current = undefined;
				return;
			}
			if (phase === "down") {
				if (tap.current && tap.current.pointerId !== event.pointerId) {
					tap.current = undefined;
					return;
				}
				if (isPdfAnnotationTarget(event.target)) {
					tap.current = undefined;
					return;
				}
				tap.current = createPdfTapIntent(event, scroll.current);
				return;
			}
			const current = tap.current;
			if (!current || current.pointerId !== event.pointerId) return;
			if (phase === "move") {
				updatePdfTapIntent(current, event);
				return;
			}
			tap.current = undefined;
			if (phase === "up" && isCompletedPdfTap(current, event))
				dispatch({ type: "select-annotation" });
		},
		[dispatch, enabled, scroll],
	);

	useEffect(() => {
		if (!enabled) tap.current = undefined;
	}, [enabled]);

	return updatePointer;
}
