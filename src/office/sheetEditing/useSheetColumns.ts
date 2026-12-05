import {
	type RefObject,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import type * as XLSX from "xlsx";
import sheetColumns, { SHEET_COLUMN_LIMIT } from "./sheetColumns";

interface Options {
	grid: RefObject<HTMLDivElement | null>;
	sheet?: XLSX.WorkSheet;
	overrides?: Record<number, number>;
	resizing?: { axis: string; index: number; size: number };
	defaultWidth: number;
	available: number;
	scale: number;
	restore?: { column?: number; left?: number };
}

export default function useSheetColumns(options: Options) {
	const {
		grid,
		sheet,
		overrides,
		resizing,
		defaultWidth,
		available,
		scale,
		restore,
	} = options;
	const layout = useMemo(
		() => sheetColumns(sheet?.["!cols"], overrides, defaultWidth),
		[sheet, overrides, defaultWidth],
	);
	const preview = useMemo(
		() =>
			resizing?.axis === "column"
				? sheetColumns(
						sheet?.["!cols"],
						{ ...overrides, [resizing.index]: resizing.size },
						defaultWidth,
					)
				: layout,
		[layout, resizing, sheet, overrides, defaultWidth],
	);
	const [position, setPosition] = useState({ sheet, left: 0 });
	const restored = useRef(false);
	const view = preview.window(
		position.sheet === sheet ? position.left / scale : 0,
		available / scale,
	);

	useLayoutEffect(() => {
		const viewport = grid.current;
		const win = viewport?.ownerDocument.defaultView;
		if (!viewport || !win || !sheet) return;
		let frame = 0;
		const measure = () => {
			frame = 0;
			const current = { preview, scale, available };
			if (!current.available) return;
			if (!restored.current) {
				restored.current = true;
				const column = Math.max(
					0,
					Math.min(SHEET_COLUMN_LIMIT - 1, (restore?.column || 0) * 30),
				);
				viewport.scrollLeft =
					current.preview.offsets[column] * current.scale +
					(restore?.left || 0);
			}
			const next = current.preview.window(
				viewport.scrollLeft / current.scale,
				current.available / current.scale,
			);
			const root = viewport.getRootNode() as Document | ShadowRoot;
			const active = root.activeElement;
			const cell =
				active instanceof Element && viewport.contains(active)
					? active.closest<HTMLElement>("[data-sheet-column]")
					: null;
			if (cell && !next.columns.includes(Number(cell.dataset.sheetColumn)))
				viewport.focus({ preventScroll: true });
			flushSync(() =>
				setPosition((previous) =>
					previous.sheet === sheet && previous.left === viewport.scrollLeft
						? previous
						: { sheet, left: viewport.scrollLeft },
				),
			);
		};
		const schedule = () => {
			if (!frame) frame = win.requestAnimationFrame(measure);
		};
		viewport.addEventListener("scroll", schedule, { passive: true });
		schedule();
		return () => {
			win.cancelAnimationFrame(frame);
			viewport.removeEventListener("scroll", schedule);
		};
	}, [grid, sheet, preview, scale, available, restore]);

	return {
		...view,
		total: preview.total,
		revealColumn,
	};

	function revealColumn(column: number) {
		const viewport = grid.current;
		if (!viewport) return;
		const index = Math.max(0, Math.min(SHEET_COLUMN_LIMIT - 1, column));
		const left = preview.offsets[index] * scale;
		const right = (52 + preview.offsets[index + 1]) * scale;
		if (left < viewport.scrollLeft + 52 * scale) viewport.scrollLeft = left;
		else if (right > viewport.scrollLeft + viewport.clientWidth)
			viewport.scrollLeft = Math.max(0, right - viewport.clientWidth);
		flushSync(() => setPosition({ sheet, left: viewport.scrollLeft }));
	}
}
