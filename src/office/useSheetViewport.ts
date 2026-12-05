import {
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
	type RefObject,
} from "react";
import { flushSync } from "react-dom";
import {
	defaultRangeExtractor,
	observeElementOffset,
	useVirtualizer,
	type VirtualizerOptions,
} from "@tanstack/react-virtual";
import ResizeObserverFallback from "resize-observer-polyfill";

import {
	DEFAULT_ROW_HEIGHT,
	SHEET_ROW_LIMIT,
	type RowGeometry,
} from "./sheetDimensions";
export { SHEET_ROW_LIMIT } from "./sheetDimensions";
const WINDOW_ROWS = 10000;
const OVERSCAN = 8;
export interface SheetPosition {
	topRow: number;
	rowOffset: number;
	left: number;
}
export interface SheetRestore extends Partial<SheetPosition> {
	/** Older checkpoints stored a 100-row page and its local pixel scroll. */
	row?: number;
	top?: number;
}
type View = {
	sheet: object | undefined;
	base: number;
	extent: number;
	geometry: RowGeometry;
	width: number;
	columnWidth: number;
	header: number;
	scale: number;
};
const clampRow = (row: number) =>
	Math.max(0, Math.min(SHEET_ROW_LIMIT - 1, Math.floor(row)));
const windowBase = (row: number) =>
	Math.max(0, Math.min(SHEET_ROW_LIMIT - WINDOW_ROWS, row - WINDOW_ROWS / 2));

/** A bounded native scroll surface; workbook rows and virtual rows never share state. */
export function useSheetViewport(
	grid: RefObject<HTMLDivElement | null>,
	table: RefObject<HTMLTableElement | null>,
	zoom: RefObject<number>,
	sheet: object | undefined,
	minimum: number,
	selectedRow: number,
	geometry: RowGeometry,
	restore?: SheetRestore,
) {
	const initial = (): View => ({
		sheet,
		base: 0,
		extent: minimum,
		geometry,
		width: 0,
		columnWidth: 100,
		header: 34,
		scale: zoom.current,
	});
	const [view, setView] = useState(initial);
	const current = view.sheet === sheet ? view : initial();
	const sizes = useRef(geometry);
	sizes.current = geometry;
	const live = useRef(current);
	live.current = current;
	const selection = useRef(selectedRow);
	selection.current = selectedRow;
	const minimumRef = useRef(minimum);
	minimumRef.current = minimum;
	const restored = useRef(false);
	const position = useRef<SheetPosition>({ topRow: 0, rowOffset: 0, left: 0 });
	const measured = useRef({ width: 0, height: 0, hidden: false });
	const refresh = useRef<(() => Promise<void>) | undefined>(undefined);
	const destination = useRef<
		{ row: number; align: "nearest" | "start" } | undefined
	>(undefined);
	const offsetChanged =
		useRef<(offset: number, scrolling: boolean) => void>(undefined);
	const rectChanged =
		useRef<(rect: { width: number; height: number }) => void>(undefined);
	const extent = Math.min(
		SHEET_ROW_LIMIT,
		Math.max(current.extent, minimum, selectedRow + 1),
	);
	const count = Math.min(WINDOW_ROWS, extent - current.base);
	const observeRect = useCallback<
		NonNullable<
			VirtualizerOptions<
				HTMLDivElement,
				HTMLTableRowElement
			>["observeElementRect"]
		>
	>((_instance, callback) => {
		rectChanged.current = callback;
		return () => {
			rectChanged.current = undefined;
		};
	}, []);
	const observeOffset = useCallback<
		typeof observeElementOffset<HTMLDivElement>
	>((instance, callback) => {
		offsetChanged.current = callback;
		const cleanup = observeElementOffset(instance, callback);
		return () => {
			offsetChanged.current = undefined;
			cleanup?.();
		};
	}, []);
	const virtualizer = useVirtualizer({
		count,
		getScrollElement: () => grid.current,
		estimateSize: (index) =>
			current.geometry.height(current.base + index) * current.scale,
		getItemKey: useCallback(
			(index: number) => current.base + index,
			[sheet, current.base],
		),
		overscan: OVERSCAN,
		scrollMargin: current.header * current.scale,
		observeElementRect: observeRect,
		observeElementOffset: observeOffset,
		useFlushSync: false,
		enabled: !!sheet,
		rangeExtractor: (range) => {
			const rows = defaultRangeExtractor(range);
			// Retain the focused cell while scrolling within this window, without
			// mounting every intervening row or scrolling the selection back into view.
			const active = (table.current?.getRootNode() as Document | ShadowRoot)
				?.activeElement;
			const focused =
				active && table.current?.contains(active)
					? active.closest<HTMLTableRowElement>("[data-sheet-row]")
					: null;
			const index = focused
				? Number(focused.dataset.sheetRow) - current.base
				: -1;
			if (index >= 0 && index < count && !rows.includes(index))
				rows.push(index);
			return rows.sort((a, b) => a - b);
		},
	});

	function rememberScroll() {
		const viewport = grid.current,
			state = live.current;
		if (
			viewport?.isConnected &&
			viewport.clientWidth &&
			viewport.clientHeight &&
			!measured.current.hidden &&
			viewport.clientWidth === measured.current.width &&
			viewport.clientHeight === measured.current.height
		) {
			const units = viewport.scrollTop / state.scale;
			const absolute = units + state.geometry.offset(state.base);
			const row = state.geometry.rowAt(absolute);
			position.current = {
				topRow: row,
				rowOffset: absolute - state.geometry.offset(row),
				left: viewport.scrollLeft,
			};
		}
		return position.current;
	}

	useLayoutEffect(() => {
		const viewport = grid.current,
			surface = table.current;
		if (!sheet || !viewport || !surface) return;
		const win = viewport.ownerDocument.defaultView!;
		let frame = 0,
			closed = false,
			first = true;
		const recovery = !restored.current ? restore : undefined;
		restored.current = true;
		const waiting: (() => void)[] = [];
		const settle = () => waiting.splice(0).forEach((done) => done());
		const schedule = () => {
			if (!closed && !frame) frame = win.requestAnimationFrame(measure);
		};
		const measure = () => {
			frame = 0;
			if (closed) return;
			const height = viewport.clientHeight,
				width = viewport.clientWidth;
			if (!viewport.isConnected || !surface.isConnected || !height || !width) {
				measured.current.hidden = true;
				settle();
				return;
			}
			const previous = live.current;
			const geometry = sizes.current;
			const header =
				(surface.tHead?.getBoundingClientRect().height ||
					previous.header * previous.scale) / previous.scale;
			const scale = zoom.current;
			if (![header, scale].every((n) => Number.isFinite(n) && n > 0)) {
				settle();
				return;
			}
			let anchor = first
				? { topRow: 0, rowOffset: 0, left: 0 }
				: rememberScroll();
			if (first && recovery) {
				const units = Math.max(0, recovery.top || 0) / scale;
				anchor = {
					topRow: clampRow(
						recovery.topRow ??
							(recovery.row || 0) * 100 +
								Math.floor(units / DEFAULT_ROW_HEIGHT),
					),
					rowOffset: Math.max(
						0,
						recovery.rowOffset ?? units % DEFAULT_ROW_HEIGHT,
					),
					left: Math.max(0, recovery.left || 0),
				};
			}
			const target = destination.current;
			const visibleHeight = Math.max(1, height / scale - header);
			if (target) {
				if (target.align === "start" || target.row < anchor.topRow)
					anchor = { ...anchor, topRow: target.row, rowOffset: 0 };
				else if (
					geometry.offset(target.row + 1) >
					geometry.offset(anchor.topRow) + anchor.rowOffset + visibleHeight
				) {
					const y = Math.max(
						0,
						geometry.offset(target.row + 1) - visibleHeight,
					);
					const row = Math.min(target.row, geometry.rowAt(y));
					anchor = {
						...anchor,
						topRow: row,
						rowOffset: row === target.row ? 0 : y - geometry.offset(row),
					};
				}
			}
			const bottomRow = geometry.rowAt(
				geometry.offset(anchor.topRow) + anchor.rowOffset + visibleHeight,
			);
			let nextExtent = Math.min(
				SHEET_ROW_LIMIT,
				Math.max(
					previous.extent,
					minimumRef.current,
					selection.current + 1,
					bottomRow + 2,
				),
			);
			if (
				!first &&
				!target &&
				viewport.dataset.docsPinching !== "true" &&
				viewport.scrollTop > 0 &&
				bottomRow >= nextExtent - 8
			)
				nextExtent = Math.min(SHEET_ROW_LIMIT, nextExtent + 100);
			let base = previous.base;
			const outside = anchor.topRow < base || bottomRow >= base + WINDOW_ROWS;
			if (
				outside ||
				((first || target || viewport.dataset.docsPinching !== "true") &&
					((base > 0 && anchor.topRow - base < 500) ||
						(base + WINDOW_ROWS < nextExtent &&
							anchor.topRow - base > WINDOW_ROWS - 500)))
			)
				base = windowBase(anchor.topRow);
			const columnWidth =
				parseFloat(
					win
						.getComputedStyle(viewport)
						.getPropertyValue("--sheet-column-width"),
				) || 100;
			const next = {
				sheet,
				base,
				extent: nextExtent,
				geometry,
				width,
				columnWidth,
				header,
				scale,
			};
			const changed =
				first ||
				measured.current.hidden ||
				width !== measured.current.width ||
				height !== measured.current.height ||
				Object.keys(next).some(
					(key) => next[key as keyof View] !== previous[key as keyof View],
				);
			if (changed) {
				if (
					base !== previous.base &&
					surface.contains(
						surface.getRootNode() instanceof ShadowRoot
							? (surface.getRootNode() as ShadowRoot).activeElement
							: surface.ownerDocument.activeElement,
					)
				)
					viewport.focus({ preventScroll: true });
				flushSync(() => setView(next));
			}
			if (closed) return;
			// Resize the scroll surface before correcting offsets, so the browser
			// cannot clamp a navigation/zoom target against the previous layout.
			if (changed || target) {
				viewport.scrollTop =
					(geometry.offset(anchor.topRow) -
						geometry.offset(base) +
						Math.min(anchor.rowOffset, geometry.height(anchor.topRow) - 0.01)) *
					scale;
				viewport.scrollLeft = anchor.left;
			}
			flushSync(() => {
				if (first || geometry !== previous.geometry || scale !== previous.scale)
					virtualizer.measure();
				rectChanged.current?.({ width, height });
				offsetChanged.current?.(viewport.scrollTop, false);
			});
			measured.current = { width, height, hidden: false };
			first = false;
			destination.current = undefined;
			rememberScroll();
			settle();
		};
		refresh.current = () =>
			new Promise<void>((resolve) => {
				waiting.push(resolve);
				schedule();
			});
		const observer = new (win.ResizeObserver || ResizeObserverFallback)(
			schedule,
		);
		observer.observe(viewport);
		observer.observe(surface.tHead!);
		viewport.addEventListener("scroll", schedule, { passive: true });
		schedule();
		return () => {
			closed = true;
			refresh.current = undefined;
			destination.current = undefined;
			observer.disconnect();
			viewport.removeEventListener("scroll", schedule);
			win.cancelAnimationFrame(frame);
			settle();
		};
	}, [grid, table, zoom, sheet]);

	useLayoutEffect(() => {
		void refresh.current?.();
	}, [geometry]);

	function setZoom(value: number) {
		if (!Number.isFinite(value)) return Promise.resolve();
		zoom.current = Math.max(0.5, Math.min(3, value));
		return refresh.current?.() || Promise.resolve();
	}
	function revealRow(row: number, align: "nearest" | "start" = "nearest") {
		destination.current = { row: clampRow(row), align };
		return refresh.current?.() || Promise.resolve();
	}
	const rows = virtualizer
		.getVirtualItems()
		.map((item) => item.index + current.base);
	return {
		rows,
		base: current.base,
		count,
		geometry: current.geometry,
		width: current.width,
		columnWidth: current.columnWidth,
		scale: current.scale,
		setZoom,
		revealRow,
		rememberScroll,
	};
}
