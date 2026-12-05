import { recoveryValue } from "../../recovery/controller";
import { contentState } from "../contentState";
import { sheetContent } from "./sheetContent";
import { createUniver, LocaleType } from "@univerjs/presets";
import {
	IUndoRedoService,
	LifecycleService,
	LifecycleStages,
	type IWorkbookData,
	type ICellData,
} from "@univerjs/core";
import { UniverSheetsCorePreset } from "@univerjs/preset-sheets-core";
import "@univerjs/preset-sheets-core/lib/index.css";
import enUS from "@univerjs/preset-sheets-core/locales/en-US";
import { formulaBar } from "./formulaBar";
import { formatSheetRange } from "./sheetFormatting";
import { serve } from "./bridge";
import { conversionWorker } from "./conversion";
import { sheetReadOnlyReason } from "../sheetPolicy";
import type { EditorSession, EditorState, EditorSelection } from "../types";

export async function openSheets(input: {
	bytes: ArrayBuffer;
	recovery?: import("../../recovery/store").RecoveryPayload;
	name: string;
	readOnly: boolean;
}): Promise<EditorSession> {
	const recovered = recoveryValue<{
		data: IWorkbookData;
		saved: ReturnType<typeof sheetContent>;
	}>(input.recovery, "sheets");
	const reason = await sheetReadOnlyReason(input.bytes);
	if (reason) throw Error(reason);
	const converter = conversionWorker(
		new URL("conversionWorker.js", import.meta.url),
	);
	let data: IWorkbookData;
	try {
		data = await converter.call<IWorkbookData>("open", input);
	} catch (error) {
		converter.dispose();
		throw error;
	}
	const { univer, univerAPI: api } = createUniver({
		locale: LocaleType.EN_US,
		locales: { [LocaleType.EN_US]: enUS },
		presets: [
			UniverSheetsCorePreset({
				container: "editor",
				header: false,
				toolbar: false,
				contextMenu: false,
				disableAutoFocus: true,
				formulaBar: false,
			}),
		],
	});
	const container = document.getElementById("editor")!;
	container.style.backgroundColor = "var(--primary, #ffffff)";
	const channels = getComputedStyle(container)
		.backgroundColor.match(/[\d.]+/g)
		?.map(Number);
	if (channels && channels.length >= 3)
		api.toggleDarkMode(
			channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722 < 128,
		);
	const book = api.createWorkbook(recovered?.data || data);
	book.setEditable(!input.readOnly);
	const content = contentState(sheetContent(book.save()));
	if (recovered) content.restore(recovered.saved);
	let contentRevision = -1,
		snapshot = sheetContent(book.save());
	const currentContent = () => {
		if (contentRevision !== revision) {
			snapshot = sheetContent(book.save());
			contentRevision = revision;
		}
		return snapshot;
	};
	const undo = univer.__getInjector().get(IUndoRedoService);
	let revision = 0,
		loaded = false,
		closed = false,
		busy = false,
		pendingInput = false,
		formulaDirty = false,
		surface = 0,
		explicitSheet = false;
	let formula: ReturnType<typeof formulaBar> | undefined;
	let history = { undos: 0, redos: 0 },
		previousUndo = undo.pitchTopUndoElement(),
		previousRedo = undo.pitchTopRedoElement();
	const listeners = new Set<() => void>();
	const publish = () => {
		if (!closed) {
			formula?.refresh();
			for (const listener of listeners) listener();
		}
	};
	formula = formulaBar({
		canEdit: () => loaded && !closed && !input.readOnly && !busy,
		dirty: (value) => {
			formulaDirty = value;
			publish();
		},
		read: () => {
			const sheet = book.getActiveSheet(),
				range = sheet.getActiveCell() || sheet.getRange("A1"),
				cell = range.getCellData();
			return {
				address: range.getA1Notation(),
				text: cell?.f || String(cell?.v ?? ""),
				commit: (text) => {
					range.setValue(
						text.startsWith("=")
							? { f: text, v: null }
							: text.trim() !== "" && Number.isFinite(Number(text))
								? Number(text)
								: text,
					);
				},
			};
		},
	});
	const ready = univer
		.__getInjector()
		.get(LifecycleService)
		.onStage(LifecycleStages.Rendered)
		.then(
			() =>
				new Promise<void>((resolve) =>
					requestAnimationFrame(() => {
						if (!closed) {
							undo.clearUndoRedo(book.getId());
							loaded = true;
							publish();
						}
						resolve();
					}),
				),
		);
	const historySubscription = undo.undoRedoStatus$.subscribe((status) => {
		const top = undo.pitchTopUndoElement(),
			redo = undo.pitchTopRedoElement();
		if (loaded && (top !== previousUndo || redo !== previousRedo)) revision++;
		previousUndo = top;
		previousRedo = redo;
		history = status;
		publish();
	});
	const subscriptions = [
		api.addEvent(api.Event.SelectionChanged, () => {
			explicitSheet = false;
			publish();
		}),
		api.addEvent(api.Event.ActiveSheetChanged, () => {
			surface++;
			explicitSheet = false;
			publish();
		}),
		api.addEvent(api.Event.SheetEditChanging, () => {
			pendingInput = true;
			publish();
		}),
		api.addEvent(api.Event.SheetEditEnded, () => {
			pendingInput = false;
			publish();
		}),
	];
	function selectionKind() {
		const sheet = book.getActiveSheet(),
			range = sheet.getActiveRange()?.getRange();
		if (explicitSheet) return "sheet";
		if (
			range &&
			range.startColumn === 0 &&
			range.endColumn === sheet.getMaxColumns() - 1
		)
			return "rows";
		if (
			range &&
			range.startRow === 0 &&
			range.endRow === sheet.getMaxRows() - 1
		)
			return "columns";
		return "cells";
	}
	const writable = () => loaded && !closed && !input.readOnly && !busy;
	const commentText = () => {
		const note = book.getActiveSheet().getActiveRange()?.getCellData()
			?.custom?.excelNote;
		return typeof note === "string"
			? note
			: (note?.texts || []).map((run: { text: string }) => run.text).join("");
	};
	const state = (): EditorState => {
		const sheet = book.getActiveSheet(),
			range = sheet.getActiveRange(),
			style = range?.getCellStyleData(),
			kind = selectionKind(),
			enabled = writable();
		return {
			revision,
			dirty: content.isDirty(currentContent()),
			readOnly: input.readOnly,
			busy: !loaded || busy,
			pendingInput: pendingInput || formulaDirty,
			fontSize: range?.getFontSize() ?? null,
			selection: { kind, id: sheet.getSheetId() },
			page: {
				index: sheet.getIndex(),
				count: book.getNumSheets(),
				names: book.getSheets().map((s) => s.getSheetName()),
			},
			inputCapabilities: { text: false, keys: [], clipboard: false },
			capabilities: {
				"edit-cell": { enabled },
				"clear-cell": { enabled },
				format: { enabled },
				bold: { enabled, selected: style?.bl === 1 },
				italic: { enabled, selected: style?.it === 1 },
				"text-color": { enabled },
				"fill-color": { enabled },
				"number-format": { enabled },
				comment: {
					selected: !!commentText(),
					enabled:
						enabled &&
						range?.getRange().startRow === range?.getRange().endRow &&
						range?.getRange().startColumn === range?.getRange().endColumn,
				},
				"merge-cells": { enabled: enabled && !!range && !range.isMerged() },
				"unmerge-cells": { enabled: enabled && !!range?.isMerged() },
				"insert-row": { enabled },
				"insert-column": { enabled },
				"add-sheet": { enabled },
				"rename-sheet": { enabled },
				"move-sheet": { enabled: enabled && book.getNumSheets() > 1 },
				"select-structure": { enabled },
				"select-sheet": { enabled: true },
				"go-to": { enabled: true },
				find: { enabled: true },
				undo: { enabled: enabled && history.undos > 0 },
				redo: { enabled: enabled && history.redos > 0 },
				...(kind !== "cells" && !input.readOnly
					? {
							"delete-object": {
								enabled:
									enabled &&
									(kind === "sheet"
										? book.getNumSheets() > 1
										: !!range &&
											(kind === "rows"
												? range.getRange().endRow -
														range.getRange().startRow +
														1 <
													sheet.getMaxRows()
												: range.getRange().endColumn -
														range.getRange().startColumn +
														1 <
													sheet.getMaxColumns())),
							},
						}
					: {}),
			},
		};
	};
	const capture = async (): Promise<EditorSelection> => ({
		revision,
		value: {
			surface,
			sheetId: book.getActiveSheet().getSheetId(),
			range: book.getActiveSheet().getActiveRange()?.getRange(),
			size: state().fontSize,
			kind: selectionKind(),
			comment: commentText(),
			color: book.getActiveSheet().getActiveRange()?.getCellStyleData()?.cl
				?.rgb,
			fill: book.getActiveSheet().getActiveRange()?.getCellStyleData()?.bg?.rgb,
			target: `${book.getActiveSheet().getSheetName()}!${book.getActiveSheet().getActiveRange()?.getA1Notation() || ""}`,
		},
	});
	const commit = async () => {
		formula?.commit();
		if (book.isCellEditing()) {
			await book.endEditingAsync(true);
			if (book.isCellEditing())
				throw Error("Finish editing the cell before saving.");
		}
	};
	return {
		ready,
		getState: state,
		subscribe(fn) {
			listeners.add(fn);
			return () => listeners.delete(fn);
		},
		captureSelection: capture,
		async restoreSelection(selection) {
			const saved = selection.value as Awaited<
				ReturnType<typeof capture>
			>["value"] & {
				surface: number;
				sheetId: string;
				range?: {
					startRow: number;
					startColumn: number;
					endRow: number;
					endColumn: number;
				};
				kind: string;
			};
			if (
				selection.revision !== revision ||
				saved.surface !== surface ||
				saved.sheetId !== book.getActiveSheet().getSheetId()
			)
				throw Error("The worksheet selection changed.");
			if (saved.range) {
				const r = saved.range;
				book
					.getActiveSheet()
					.getRange(
						r.startRow,
						r.startColumn,
						r.endRow - r.startRow + 1,
						r.endColumn - r.startColumn + 1,
					)
					.activate();
			}
			explicitSheet = saved.kind === "sheet";
		},
		async execute(action, value) {
			if (!state().capabilities[action]?.enabled) return;
			const sheet = book.getActiveSheet(),
				range = sheet.getActiveRange();
			if (action === "undo") {
				await api.undo();
				return;
			}
			if (action === "redo") {
				await api.redo();
				return;
			}
			if (action === "select-sheet") {
				const target = book.getSheets()[Number(value)];
				if (target) target.activate();
				return;
			}
			if (action === "select-structure") {
				explicitSheet = true;
				publish();
				return;
			}
			if (action === "go-to") {
				sheet.getRange(String(value)).activate();
				return;
			}
			if (action === "find") {
				const query = String(value).toLowerCase(),
					snapshot = book.save();
				for (const id of snapshot.sheetOrder)
					for (const [r, row] of Object.entries(
						snapshot.sheets[id].cellData || {},
					))
						for (const [c, cell] of Object.entries(
							(row || {}) as Record<number, ICellData>,
						))
							if (
								cell &&
								String(cell.v ?? "")
									.toLowerCase()
									.includes(query)
							) {
								const target = book.getSheetBySheetId(id)!;
								target.activate();
								target.getRange(+r, +c).activate();
								return;
							}
				throw Error("No matches found.");
			}
			await commit();
			switch (action) {
				case "edit-cell":
					book.startEditing();
					break;
				case "clear-cell":
					range?.clear({ contentsOnly: true });
					break;
				case "bold":
					if (range)
						formatSheetRange(range, {
							bl: state().capabilities.bold?.selected ? 0 : 1,
						});
					break;
				case "italic":
					if (range)
						formatSheetRange(range, {
							it: state().capabilities.italic?.selected ? 0 : 1,
						});
					break;
				case "format": {
					const size = Number((value as { size: number }).size);
					if (range && size >= 1 && size <= 200)
						formatSheetRange(range, { fs: size });
					break;
				}
				case "text-color":
					if (range) formatSheetRange(range, { cl: { rgb: String(value) } });
					break;
				case "fill-color":
					if (range) formatSheetRange(range, { bg: { rgb: String(value) } });
					break;
				case "number-format":
					range?.setNumberFormat(String(value));
					break;
				case "comment": {
					const cell = range?.getCellData();
					if (range && String(value) !== commentText())
						range.setValue({
							...cell,
							custom: { ...cell?.custom, excelNote: String(value) },
						});
					break;
				}
				case "merge-cells":
					range?.merge();
					break;
				case "unmerge-cells":
					range?.breakApart();
					break;
				case "insert-row":
					if (range) {
						const r = range.getRange();
						sheet.insertRowsBefore(r.startRow, r.endRow - r.startRow + 1);
					}
					break;
				case "insert-column":
					if (range) {
						const r = range.getRange();
						sheet.insertColumnsBefore(
							r.startColumn,
							r.endColumn - r.startColumn + 1,
						);
					}
					break;
				case "add-sheet":
					book.insertSheet(String(value));
					break;
				case "rename-sheet":
					sheet.setName(String(value));
					break;
				case "move-sheet":
					book.moveSheet(sheet, Number(value));
					break;
				case "delete-object": {
					const kind = selectionKind(),
						r = range?.getRange();
					if (kind === "sheet" && book.getNumSheets() > 1)
						book.deleteSheet(sheet);
					else if (
						r &&
						kind === "rows" &&
						r.endRow - r.startRow + 1 < sheet.getMaxRows()
					)
						sheet.deleteRows(r.startRow, r.endRow - r.startRow + 1);
					else if (
						r &&
						kind === "columns" &&
						r.endColumn - r.startColumn + 1 < sheet.getMaxColumns()
					)
						sheet.deleteColumns(r.startColumn, r.endColumn - r.startColumn + 1);
					explicitSheet = false;
					break;
				}
			}
			publish();
		},
		commit,
		async captureRecovery() {
			return {
				version: 1,
				kind: "sheets",
				dirty: content.isDirty(currentContent()),
				value: { data: book.save(), saved: content.saved },
			};
		},
		async serialize(name, expected) {
			if (expected !== revision || !writable() || pendingInput || formulaDirty)
				throw Error("The workbook changed or has unfinished input.");
			if (!/\.xlsx$/i.test(name)) throw Error("Keep the .xlsx extension.");
			if (revision === 0 && !recovered) {
				content.prepare(revision, currentContent());
				return { revision, bytes: input.bytes.slice(0) };
			}
			const prepared = currentContent();
			busy = true;
			publish();
			try {
				const bytes = await converter.call<ArrayBuffer>("save", {
					snapshot: book.save(),
					name,
				});
				if (closed || expected !== revision)
					throw Error("The workbook changed while saving.");
				content.prepare(revision, prepared);
				return { revision, bytes };
			} finally {
				busy = false;
				publish();
			}
		},
		async acknowledgeSave(savedRevision) {
			content.acknowledge(savedRevision);
			publish();
		},
		dispose() {
			if (closed) return;
			closed = true;
			historySubscription.unsubscribe();
			subscriptions.forEach((s) => s.dispose());
			listeners.clear();
			formula?.dispose();
			converter.dispose();
			univer.dispose();
		},
	};
}
serve(openSheets);
