import type { WorkspaceHost } from "../../host/types";
import type { CSSProperties } from "react";
import { useRef, useState } from "react";
import * as XLSX from "xlsx";
import { getContrastingColor } from "../../lib/color";
import { fontFamilies } from "../formatting/formattingTools";
import pickOfficeColor from "../formatting/pickOfficeColor";
import { baselineStyle } from "./baseline";
import resolveCellStyle, { applyCellStyle } from "./formatting";
import type { CellStyle, SheetSelection, WorkbookFormatting } from "./types";

interface Options {
	book?: XLSX.WorkBook;
	host: WorkspaceHost;
	sheetName: string;
	row: number;
	column: number;
	disabled: boolean;
	formatting: WorkbookFormatting;
	onChange: (formatting: WorkbookFormatting) => void;
	beforeAction: () => boolean;
}

export default function useSheetFormatting(options: Options) {
	const [selected, setSelected] = useState<
		SheetSelection & { sheet: string }
	>();
	const selection: SheetSelection =
		selected?.sheet === options.sheetName
			? selected
			: { kind: "cell", row: options.row, column: options.column };
	const current = useRef({ ...options, selection });
	current.current = { ...options, selection };
	const style = cellStyle(options.row, options.column);
	const actions = {
		bold: () => apply({ bold: !style.bold }),
		italic: () => apply({ italic: !style.italic }),
		underline: () => apply({ underline: !style.underline }),
		strikethrough: () => apply({ strikethrough: !style.strikethrough }),
		"text-color": () => chooseColor("color"),
		"fill-color": () => chooseColor("fill"),
		"font-family": () =>
			choose(
				"Font family",
				fontFamilies,
				style.fontFamily || "Calibri",
				(fontFamily) => ({ fontFamily }),
			),
		format: () =>
			choose(
				"Font size",
				[8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72].map(
					String,
				),
				String(style.fontSize || 12),
				(size) => ({ fontSize: Number(size) }),
			),
		"align-left": () => apply({ horizontal: "left" }),
		"align-center": () => apply({ horizontal: "center" }),
		"align-right": () => apply({ horizontal: "right" }),
		"wrap-text": () => apply({ wrapText: !style.wrapText }),
	};
	const toolbar = Object.fromEntries(
		Object.keys(actions).map((id, index) => [
			id,
			{
				label: labels[id],
				icon: id === "wrap-text" ? "wrap" : id === "fill-color" ? "fill" : id,
				group: "format",
				order: index + 1,
				disabled: options.disabled,
				...(id === "format"
					? { label: "Font size", value: String(style.fontSize || 12) }
					: {}),
				...(id === "font-family"
					? { value: style.fontFamily || "Calibri" }
					: {}),
				...(["bold", "italic", "underline", "strikethrough"].includes(id)
					? { pressed: Boolean(style[id as keyof CellStyle]) }
					: {}),
				...(id === "wrap-text" ? { pressed: Boolean(style.wrapText) } : {}),
				...(id.startsWith("align-")
					? { pressed: style.horizontal === id.slice(6) }
					: {}),
			},
		]),
	);
	return { selection, actions, toolbar, select, includes, css };

	function select(kind: SheetSelection["kind"], row: number, column: number) {
		setSelected({ kind, row, column, sheet: options.sheetName });
	}
	function includes(row: number, column: number) {
		return selection.kind === "row"
			? row === selection.row
			: selection.kind === "column"
				? column === selection.column
				: row === options.row && column === options.column;
	}
	function cellStyle(row: number, column: number) {
		const address = XLSX.utils.encode_cell({ r: row, c: column });
		return resolveCellStyle(
			baselineStyle(options.book, options.sheetName, address, row, column),
			options.formatting[options.sheetName],
			row,
			column,
		);
	}
	function css(row: number, column: number): CSSProperties {
		const style = cellStyle(row, column);
		return {
			color:
				style.color ||
				(style.fill ? getContrastingColor(style.fill) : "var(--primary-text)"),
			backgroundColor: style.fill || "var(--primary)",
			fontFamily: `${JSON.stringify(style.fontFamily || "Calibri")}, Arial, sans-serif`,
			fontSize: `${((style.fontSize || 12) * 4) / 3}px`,
			fontWeight: style.bold ? "bold" : "normal",
			fontStyle: style.italic ? "italic" : "normal",
			textDecoration:
				[
					style.underline ? "underline" : "",
					style.strikethrough ? "line-through" : "",
				]
					.filter(Boolean)
					.join(" ") || "none",
			textAlign: style.horizontal,
			verticalAlign: style.vertical,
			whiteSpace: style.wrapText ? "pre-wrap" : undefined,
			overflowWrap: style.wrapText ? "anywhere" : undefined,
		};
	}
	function apply(patch: CellStyle) {
		if (!current.current.beforeAction()) return;
		const latest = current.current;
		if (latest.disabled || !latest.host.isActive()) return;
		latest.onChange({
			...latest.formatting,
			[latest.sheetName]: applyCellStyle(
				latest.formatting[latest.sheetName],
				latest.selection,
				patch,
			),
		});
	}
	async function chooseColor(key: "color" | "fill") {
		const defaultColor = style.fill
			? getContrastingColor(style.fill)
			: getComputedStyle(options.host.root.host)
					.getPropertyValue("--primary-text")
					.trim();
		await dialog(
			() =>
				pickOfficeColor(
					options.host,
					style[key] || (key === "color" ? defaultColor : "#ffffff"),
					{
						label: key === "color" ? "Text color" : "Cell color",
						clearLabel: key === "color" ? "Automatic text color" : "No fill",
						cleared: !style[key],
					},
				),
			(color) => ({ [key]: color ?? null }),
		);
	}
	async function choose(
		title: string,
		values: string[],
		selected: string,
		patch: (value: string) => CellStyle,
	) {
		await dialog(
			() =>
				options.host.dialogs.select(
					title,
					values.map((value) => ({ value, text: value })),
					selected,
				),
			patch,
		);
	}
	async function dialog<Value>(
		pick: () => Promise<Value | null>,
		patch: (value: Value) => CellStyle,
	) {
		if (!current.current.beforeAction()) return;
		const snapshot = current.current;
		if (snapshot.disabled) return;
		const value = await pick();
		if (
			value === null ||
			JSON.stringify(current.current.selection) !==
				JSON.stringify(snapshot.selection) ||
			current.current.formatting !== snapshot.formatting ||
			current.current.sheetName !== snapshot.sheetName
		)
			return;
		apply(patch(value));
	}
}

const labels: Record<string, string> = {
	bold: "Bold",
	italic: "Italic",
	underline: "Underline",
	strikethrough: "Strikethrough",
	"text-color": "Text color",
	"fill-color": "Cell color",
	"font-family": "Font family",
	format: "Font size",
	"align-left": "Align left",
	"align-center": "Align center",
	"align-right": "Align right",
	"wrap-text": "Wrap text",
};
