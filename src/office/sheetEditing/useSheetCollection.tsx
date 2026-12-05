import type { WorkspaceHost } from "../../host/types";
import { useEffect, useMemo, useRef } from "react";
import type * as XLSX from "xlsx";
import { baselines } from "./baseline";
import sheetDefinitions, {
	addSheet,
	moveSheet,
	renameSheet,
	type SheetDefinition,
} from "./sheetCollection";

interface Options {
	book?: XLSX.WorkBook;
	host: WorkspaceHost;
	selected: string;
	sheets?: SheetDefinition[];
	disabled: boolean;
	beforeAction: () => boolean;
	onChange: (sheets: SheetDefinition[] | undefined) => void;
	onSelect: (id: string) => void;
}

export default function useSheetCollection(options: Options) {
	const protection =
		options.book && baselines.get(options.book)?.workbookProtection;
	const disabled =
		options.disabled ||
		["1", "true"].includes(protection?.getAttribute("lockStructure") || "");
	const sheets = useMemo(
		() => sheetDefinitions(options.book, options.sheets),
		[options.book, options.sheets],
	);
	const name =
		sheets.find((sheet) => sheet.id === options.selected)?.name || "";
	const latest = useRef({ ...options, disabled, sheets });
	latest.current = { ...options, disabled, sheets };
	useEffect(() => {
		(
			options.host as WorkspaceHost & {
				setSheetInfo?: (info: {
					name: string;
					editable: boolean;
					count: number;
				}) => void;
			}
		).setSheetInfo?.({ name, editable: !disabled, count: sheets.length });
	}, [options.host, disabled, name, sheets.length]);
	useEffect(() => {
		if (sheets.length && !sheets.some((sheet) => sheet.id === options.selected))
			options.onSelect(sheets[0].id);
	}, [sheets, options.selected, options.onSelect]);
	return { sheets, name, disabled, add, rename, move };

	function available() {
		return (
			!latest.current.disabled &&
			latest.current.host.isActive() &&
			latest.current.beforeAction()
		);
	}
	function change(next: SheetDefinition[]) {
		const current = latest.current;
		const original = sheetDefinitions(current.book);
		current.onChange(
			JSON.stringify(original) === JSON.stringify(next) ? undefined : next,
		);
	}
	function add() {
		if (!available()) return;
		const next = addSheet(latest.current.sheets);
		change(next);
		latest.current.onSelect(next[next.length - 1].id);
	}
	async function rename() {
		if (!available()) return;
		const current = latest.current;
		const name = current.sheets.find(
			(sheet) => sheet.id === current.selected,
		)?.name;
		if (!name) return;
		const value = await current.host.dialogs.prompt("Rename sheet", name);
		if (value === null || !unchanged(current)) return;
		change(renameSheet(current.sheets, current.selected, value));
	}
	function move(id: string, index: number) {
		if (!available()) return;
		const current = latest.current;
		if (current.sheets.findIndex((sheet) => sheet.id === id) === index) return;
		change(moveSheet(current.sheets, id, index));
	}
	function unchanged(snapshot: typeof latest.current) {
		return (
			!latest.current.disabled &&
			latest.current.host.isActive() &&
			latest.current.selected === snapshot.selected &&
			latest.current.sheets === snapshot.sheets
		);
	}
}
