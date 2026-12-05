import useSheetColumns from "./sheetEditing/useSheetColumns";
import SheetTabs from "./sheetEditing/SheetTabs";
import useSheetCollection from "./sheetEditing/useSheetCollection";
import sheetDefinitions, {
	worksheet,
	sheetWorksheets,
	sheetFormula,
} from "./sheetEditing/sheetCollection";
import SheetInputBar from "./sheetEditing/SheetInputBar";
import useSheetInput from "./sheetEditing/useSheetInput";
import useSheetFormatting from "./sheetEditing/useSheetFormatting";
import { recoveryValue, useRecovery } from "../recovery/controller";
import {
	Fragment,
	useEffect,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
} from "react";
import * as XLSX from "xlsx";
import { useHost } from "host/WorkspaceContext";
import { useActions, useSaveAction } from "host/actions";
import { toolbar } from "host/toolbar";
import { Loading, Message } from "../App";
import { useHistory } from "./useHistory";
import { useSheetViewport, type SheetRestore } from "./useSheetViewport";
import {
	columnSize,
	rowSize,
	rowGeometry,
	previewRowSize,
	DEFAULT_ROW_HEIGHT,
	dimensionLimits,
	sameSpreadsheetContent,
	setDimension,
	type SpreadsheetEdits,
	type WorkbookDimensions,
	type DimensionAxis,
} from "./sheetDimensions";
import { installSheetResize, type SheetResize } from "./sheetResize";
import { installPinchZoom } from "../viewport/pinch";
import {
	readWorkbook,
	spreadsheetSaveName,
	saveSpreadsheet,
	buildWorkbook,
	cellInput,
	cellValue,
	sheetRange,
	isMergedChild,
	type CellEdits,
} from "./sheetEditing/workbook";
export default function Spreadsheet({
	file,
	forceReadOnly = false,
}: {
	file: File;
	forceReadOnly?: boolean;
}) {
	const host = useHost();
	const recovered = useRef(
		recoveryValue<
			SheetRestore & {
				edits: CellEdits;
				saved: CellEdits;
				dimensions?: WorkbookDimensions;
				savedDimensions?: WorkbookDimensions;
				formatting?: import("./sheetEditing/types").WorkbookFormatting;
				sheets?: import("./sheetEditing/sheetCollection").SheetDefinition[];
				savedSheets?: import("./sheetEditing/sheetCollection").SheetDefinition[];
				savedFormatting?: import("./sheetEditing/types").WorkbookFormatting;
				sheet: string;
				selected: string;
				column: number;
				zoom: number;
			}
		>(host.recovery, "spreadsheet"),
	).current;
	const [book, setBook] = useState<XLSX.WorkBook>();
	const [sheetName, setSheetName] = useState(recovered?.sheet || "");
	const [selected, setSelected] = useState(recovered?.selected || "A1");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const alive = useRef(true),
		saving = useRef(false);
	const query = useRef("");
	const grid = useRef<HTMLDivElement>(null),
		table = useRef<HTMLTableElement>(null),
		origin = useRef<HTMLSpanElement>(null);
	const zoom = useRef(recovered?.zoom || 1);
	const history = useHistory<SpreadsheetEdits>(
		{
			cells: recovered?.edits || {},
			dimensions: recovered?.dimensions || {},
			formatting: recovered?.formatting || {},
			sheets: recovered?.sheets,
		},
		{
			cells: recovered?.saved || {},
			dimensions: recovered?.savedDimensions || {},
			formatting: recovered?.savedFormatting || {},
			sheets: recovered?.savedSheets,
		},
	);
	const sheet = worksheet(book, sheetName, history.value.sheets);
	const range = sheet ? sheetRange(sheet) : { rows: 20, columns: 8 };
	const dimensionAccess = {
		readOnly: !book || forceReadOnly || !!host.input.readOnly,
		sheets: sheetWorksheets(book, history.value.sheets),
	};
	const dirty = !sameSpreadsheetContent(
		history.value,
		history.saved,
		file.name,
		dimensionAccess,
	);
	const edits = history.value.cells[sheetName] || {};
	const dimensions = history.value.dimensions[sheetName];
	const [resizing, setResizing] = useState<SheetResize>();
	const storedRows = useMemo(
		() => rowGeometry(sheet?.["!rows"], dimensions?.rows),
		[sheet, dimensions?.rows],
	);
	const resizingRow = resizing?.axis === "row" ? resizing : undefined;
	const geometry = useMemo(
		() =>
			resizingRow
				? previewRowSize(storedRows, resizingRow.index, resizingRow.size)
				: storedRows,
		[storedRows, resizingRow],
	);
	const lastRow = useMemo(
		() =>
			Object.keys(history.value.cells[sheetName] || {}).reduce(
				(end, address) => Math.max(end, XLSX.utils.decode_cell(address).r + 1),
				Math.max(range.rows, geometry.end),
			),
		[history.value.cells, sheetName, range.rows, geometry.end],
	);
	const {
		rows,
		base,
		count,
		geometry: layoutRows,
		width: viewportWidth,
		columnWidth,
		scale,
		setZoom,
		revealRow,
		rememberScroll,
	} = useSheetViewport(
		grid,
		table,
		zoom,
		sheet,
		lastRow,
		XLSX.utils.decode_cell(selected).r,
		geometry,
		recovered,
	);
	const { columns, widths, before, after, total, revealColumn } =
		useSheetColumns({
			grid,
			sheet,
			overrides: dimensions?.columns,
			resizing,
			defaultWidth: columnWidth,
			available: viewportWidth,
			scale,
			restore: recovered,
		});
	useRecovery(
		"spreadsheet",
		() => ({
			edits: history.value.cells,
			saved: history.saved.cells,
			dimensions: history.value.dimensions,
			savedDimensions: history.saved.dimensions,
			sheets: history.value.sheets,
			savedSheets: history.saved.sheets,
			formatting: history.value.formatting,
			savedFormatting: history.saved.formatting,
			sheet: sheetName,
			selected,
			column: 0,
			zoom: zoom.current,
			...rememberScroll(),
		}),
		[history.value, history.saved, sheetName, selected],
		!!book,
		dirty,
	);
	useEffect(() => {
		alive.current = true;
		file
			.arrayBuffer()
			.then((bytes) => readWorkbook(bytes, file.name))
			.then((book) => {
				if (alive.current) {
					setBook(book);
					setSheetName(
						recovered && book.SheetNames.includes(recovered.sheet)
							? recovered.sheet
							: book.SheetNames[0],
					);
				}
			})
			.catch((error) => {
				if (alive.current) setError(error.message);
			});
		return () => {
			alive.current = false;
		};
	}, [file]);
	useEffect(() => {
		if (!sheet || !grid.current) return;
		return installPinchZoom({
			viewport: grid.current,
			// WebKit reports a zoomed element's rect divided by its own zoom.
			surface: () => origin.current,
			getScale: () => zoom.current,
			setScale: setZoom,
			min: 0.5,
		});
	}, [sheet]);
	const readOnly =
		forceReadOnly || !!host.input.readOnly || !!sheet?.["!protect"];
	const textFormat = /\.(csv|tsv)$/i.test(file.name);
	const live = useRef({
		sheet,
		selected,
		readOnly,
		busy,
		edits: history.value,
	});
	live.current = { sheet, selected, readOnly, busy, edits: history.value };
	const selectedComment =
		edits[selected]?.note ??
		sheet?.[selected]?.c?.map((c: { t: string }) => c.t).join("\n") ??
		"";

	const cellEditor = useSheetInput({
		value: textFormat
			? (edits[selected]?.input ?? cellInput(sheet?.[selected]))
			: sheetFormula(
					edits[selected]?.input ?? cellInput(sheet?.[selected]),
					sheetDefinitions(book, history.value.sheets),
				),
		address: selected,
		sheetKey: sheetName,
		disabled:
			!sheet ||
			readOnly ||
			busy ||
			isMergedChild(sheet, selected) ||
			!!sheet[selected]?.F,
		commitValue: (address, value) => {
			checkEditable(address);
			if (!textFormat) cellValue(value);
			const input = textFormat
				? value
				: sheetFormula(
						value,
						sheetDefinitions(book, history.value.sheets),
						true,
					);
			const next: CellEdits[string][string] = { ...edits[address], input };
			if (input === cellInput(sheet?.[address])) delete next.input;
			changeCell(address, next);
		},
	});
	const formatting = useSheetFormatting({
		book,
		host,
		sheetName,
		row: XLSX.utils.decode_cell(selected).r,
		column: XLSX.utils.decode_cell(selected).c,
		disabled: !sheet || readOnly || busy,
		formatting: history.value.formatting || {},
		beforeAction: cellEditor.commit,
		onChange: (next) =>
			history.change({ ...live.current.edits, formatting: next }),
	});

	const collection = useSheetCollection({
		book,
		host,
		selected: sheetName,
		sheets: history.value.sheets,
		disabled: !book || forceReadOnly || !!host.input.readOnly || busy,
		beforeAction: cellEditor.commit,
		onChange: (sheets) => history.change({ ...live.current.edits, sheets }),
		onSelect: selectSheet,
	});
	useEffect(
		() => host.setDirty(dirty || cellEditor.dirty),
		[host, dirty, cellEditor.dirty],
	);
	function selectCell(address: string, edit = false) {
		if (!cellEditor.commit()) return;
		cellEditor.blur();
		const pos = XLSX.utils.decode_cell(address);
		formatting.select("cell", pos.r, pos.c);
		setSelected(address);
		if (edit) cellEditor.start(address);
	}
	function selectHeader(kind: "row" | "column", index: number) {
		if (!cellEditor.commit()) return;
		cellEditor.blur();
		const pos = XLSX.utils.decode_cell(selected);
		formatting.select(
			kind,
			kind === "row" ? index : pos.r,
			kind === "column" ? index : pos.c,
		);
		setSelected(
			XLSX.utils.encode_cell({
				r: kind === "row" ? index : pos.r,
				c: kind === "column" ? index : pos.c,
			}),
		);
	}

	useEffect(() => {
		if (!sheet || !grid.current) return;
		return installSheetResize({
			viewport: grid.current,
			available: () =>
				alive.current &&
				host.isActive() &&
				!host.dialogs.busy &&
				live.current.sheet === sheet &&
				!live.current.busy,
			revision: () => live.current.edits,
			scale: () => zoom.current,
			preview: setResizing,
			commit: ({ axis, index, size }) => {
				const original =
					axis === "column"
						? (columnSize(sheet["!cols"]?.[index]) ??
							(parseFloat(
								getComputedStyle(grid.current!).getPropertyValue(
									"--sheet-column-width",
								),
							) ||
								100))
						: (rowSize(sheet["!rows"]?.[index]) ?? DEFAULT_ROW_HEIGHT);
				history.change(
					setDimension(
						live.current.edits,
						sheetName,
						axis,
						index,
						size,
						original,
					),
				);
			},
		});
	}, [sheet, host, history.change]);
	async function navigate(
		address: string,
		align: "nearest" | "start" = "nearest",
		focus = false,
	) {
		if (!alive.current || !host.isActive() || live.current.sheet !== sheet)
			return;
		if (!/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(address))
			throw Error("Enter a cell address such as B12.");
		const pos = XLSX.utils.decode_cell(address);
		if (pos.r >= 1048576 || pos.c >= 16384)
			throw Error("This cell is outside the worksheet limits.");
		selectCell(address);
		revealColumn(pos.c);
		await revealRow(pos.r, align);
		if (
			!alive.current ||
			!host.isActive() ||
			live.current.sheet !== sheet ||
			live.current.selected !== address
		)
			return;
		const cell = host.root.querySelector<HTMLElement>(
			'[role="gridcell"][aria-selected="true"]',
		);
		cell?.scrollIntoView({ block: "nearest", inline: "nearest" });
		if (focus) cell?.focus({ preventScroll: true });
	}
	function selectSheet(name: string) {
		if (!cellEditor.commit()) return;
		cellEditor.blur();
		formatting.select("cell", 0, 0);
		setSheetName(name);
		setSelected("A1");
	}
	function checkEditable(address: string) {
		if (readOnly) throw Error("This worksheet is read-only.");
		if (sheet && isMergedChild(sheet, address))
			throw Error("Edit the top-left cell of this merged range.");
		if (sheet?.[address]?.F)
			throw Error(
				"Array formula cells must be edited in a full spreadsheet application.",
			);
	}
	async function editCell(address = selected, comment = false) {
		if (!sheet || busy || host.dialogs.busy) return;
		checkEditable(address);
		if (!comment) {
			selectCell(address, true);
			return;
		}
		if (comment && textFormat)
			throw Error("CSV and TSV do not store comments.");
		const original = comment
			? sheet[address]?.c?.map((c: { t: string }) => c.t).join("\n") || ""
			: cellInput(sheet[address]);
		const key = comment ? "note" : "input";
		const previous = edits[address]?.[key] ?? original;
		const value = await host.dialogs.prompt(
			comment
				? `${previous ? "Edit" : "Add"} comment · ${sheetName}!${address}`
				: `Value or formula · ${address}`,
			previous,
			"textarea",
			{ capitalize: false },
		);
		if (
			value === null ||
			value === previous ||
			!host.isActive() ||
			!alive.current ||
			live.current.sheet !== sheet ||
			live.current.selected !== selected ||
			live.current.edits !== history.value ||
			live.current.readOnly ||
			live.current.busy
		)
			return;
		if (!comment && !textFormat) cellValue(value);
		const next = { ...edits[address], [key]: value };
		if (value === original) delete next[key];
		changeCell(address, next);
	}
	function changeCell(address: string, next: CellEdits[string][string]) {
		const sheetEdits = { ...edits };
		if (Object.keys(next).length) sheetEdits[address] = next;
		else delete sheetEdits[address];
		const nextEdits = { ...history.value.cells };
		if (Object.keys(sheetEdits).length) nextEdits[sheetName] = sheetEdits;
		else delete nextEdits[sheetName];
		history.change({ ...history.value, cells: nextEdits });
	}
	async function save(saveAs = false) {
		if (!book || saving.current || !cellEditor.commit()) return false;
		if (forceReadOnly || host.input.readOnly)
			throw Error("This workbook is read-only.");
		saving.current = true;
		setBusy(true);
		try {
			const snapshot = live.current.edits;
			const saved = await saveSpreadsheet(
				host,
				(name) =>
					buildWorkbook(
						book,
						snapshot.cells,
						name,
						snapshot.dimensions,
						snapshot.formatting,
						snapshot.sheets,
					),
				saveAs,
				spreadsheetSaveName(file.name, snapshot.formatting, snapshot.sheets),
			);
			if (saved && alive.current) {
				history.markSaved(snapshot);
				host.setDirty(
					!sameSpreadsheetContent(
						live.current.edits,
						snapshot,
						file.name,
						dimensionAccess,
					),
				);
			}
			return !!saved && alive.current;
		} finally {
			saving.current = false;
			if (alive.current) setBusy(false);
		}
	}
	useSaveAction(save);
	async function find(next = false, backwards = false) {
		if (!sheet) return;
		const value = next
			? query.current
			: await host.dialogs.prompt("Find in worksheet", query.current, "search");
		if (!value) return;
		query.current = value;
		const addresses = [
			...new Set([...Object.keys(sheet), ...Object.keys(edits)]),
		].filter((address) => !address.startsWith("!"));
		if (backwards) addresses.reverse();
		const index = addresses.indexOf(selected);
		const address = [
			...addresses.slice(index + 1),
			...addresses.slice(0, index + 1),
		].find((address) =>
			(edits[address]?.input ?? cellInput(sheet[address]))
				.toLowerCase()
				.includes(value.toLowerCase()),
		);
		if (address) await navigate(address);
		else await host.dialogs.error("No matching cell found.");
	}
	useActions(
		{
			...formatting.actions,
			"zoom-in": () => setZoom(zoom.current + 0.25),
			"zoom-out": () => setZoom(zoom.current - 0.25),
			"fit-width": () => setZoom(1),
			"edit-cell": () => editCell(),
			...(textFormat ? {} : { comment: () => editCell(selected, true) }),
			"clear-cell": () => {
				if (!busy && sheet) {
					checkEditable(selected);
					const next: CellEdits[string][string] = {
						...edits[selected],
						input: "",
					};
					if (cellInput(sheet[selected]) === "") delete next.input;
					changeCell(selected, next);
				}
			},
			undo: () => {
				if (!busy && !host.dialogs.busy) history.undo();
			},
			redo: () => {
				if (!busy && !host.dialogs.busy) history.redo();
			},
			find: () => find(),
			"find-next": () => find(true),
			"find-previous": () => find(true, true),
			"go-to": async () => {
				const value = await host.dialogs.prompt(
					"Go to cell",
					selected,
					"text",
					{
						capitalize: false,
					},
				);
				if (value) await navigate(value.trim().toUpperCase());
			},
			previous: () =>
				navigate(
					XLSX.utils.encode_cell({
						r: Math.max(0, rememberScroll().topRow - 100),
						c: XLSX.utils.decode_cell(selected).c,
					}),
					"start",
				),
			next: () =>
				navigate(
					XLSX.utils.encode_cell({
						r: Math.min(1048575, rememberScroll().topRow + 100),
						c: XLSX.utils.decode_cell(selected).c,
					}),
					"start",
				),
			"select-sheet": async () => {
				if (book) {
					const name = await host.dialogs.select(
						"Worksheet",
						collection.sheets.map((sheet) => ({
							value: sheet.id,
							text: sheet.name,
						})),
						sheetName,
					);
					if (name) selectSheet(name);
				}
			},
			"document-info": () =>
				host.dialogs.error(
					readOnly
						? "This worksheet is read-only."
						: `${sheetName} · ${range.rows} rows · ${range.columns} columns`,
				),
		},
		sheet && !error
			? toolbar(
					{
						...formatting.toolbar,
						undo: { disabled: !history.canUndo },
						redo: { disabled: !history.canRedo },
						"edit-cell": {
							disabled:
								readOnly ||
								isMergedChild(sheet, selected) ||
								!!sheet[selected]?.F,
						},
						"clear-cell": {
							disabled:
								readOnly ||
								isMergedChild(sheet, selected) ||
								!!sheet[selected]?.F,
						},
						...(textFormat
							? {}
							: {
									comment: {
										label: selectedComment ? "Edit comment" : "Add comment",
										disabled:
											readOnly ||
											isMergedChild(sheet, selected) ||
											!!sheet[selected]?.F,
									},
								}),
						find: {},
						"go-to": { label: `Go to cell (${selected})`, icon: "cell" },
						previous: { label: "Previous rows" },
						next: { label: "Next rows" },
					},
					busy,
				)
			: {},
	);
	if (error) return <Message text={error} />;
	if (!sheet || !book) return <Loading />;
	function resizeHandle(axis: DimensionAxis, index: number, size: number) {
		const { min, max } = dimensionLimits[axis];
		const disabled = busy;
		return (
			<span
				role="separator"
				tabIndex={disabled ? -1 : 0}
				className="sheet-resize-handle"
				data-sheet-resize={axis}
				data-index={index}
				data-active={resizing?.axis === axis && resizing.index === index}
				aria-label={
					axis === "column"
						? `Resize column ${XLSX.utils.encode_col(index)}`
						: `Resize row ${index + 1}`
				}
				aria-description="Drag the edge to resize. Use arrow keys when focused."
				aria-orientation={axis === "column" ? "vertical" : "horizontal"}
				aria-valuemin={Math.min(min, size)}
				aria-valuemax={Math.max(max, size)}
				aria-valuenow={Math.round(size)}
				aria-valuetext={`${Math.round(size)} pixels`}
				aria-disabled={disabled}
			/>
		);
	}
	function spacer(height: number) {
		return height > 0 ? (
			<tr aria-hidden="true" className="sheet-spacer">
				<td
					colSpan={columns.length + 1 + Number(before > 0) + Number(after > 0)}
					style={{ height }}
				/>
			</tr>
		) : null;
	}
	const hasEdits = Object.values(history.value.cells).some((changes) =>
		Object.values(changes).some((edit) => edit.input !== undefined),
	);
	return (
		<div className="sheet-layout">
			{resizing && (
				<output className="sheet-resize-feedback" aria-live="polite">
					{resizing.axis === "column"
						? `Column ${XLSX.utils.encode_col(resizing.index)}`
						: `Row ${resizing.index + 1}`}{" "}
					· {Math.round(resizing.size)} px
				</output>
			)}
			<div
				className="sheet-grid"
				ref={grid}
				onScroll={rememberScroll}
				tabIndex={-1}
				onKeyDown={(event) => {
					if (
						(event.target as Element).closest(
							"[data-sheet-resize], .sheet-header-select",
						)
					)
						return;
					if (event.key === "Enter") {
						event.preventDefault();
						void editCell().catch(host.dialogs.error);
						return;
					}
					const directions: Record<string, [number, number]> = {
						ArrowUp: [-1, 0],
						ArrowDown: [1, 0],
						ArrowLeft: [0, -1],
						ArrowRight: [0, 1],
					};
					const move = directions[event.key];
					if (!move) return;
					event.preventDefault();
					const pos = XLSX.utils.decode_cell(selected);
					void navigate(
						XLSX.utils.encode_cell({
							r: Math.max(0, Math.min(1048575, pos.r + move[0])),
							c: Math.max(0, Math.min(16383, pos.c + move[1])),
						}),
						"nearest",
						true,
					).catch(host.dialogs.error);
				}}
			>
				<span ref={origin} className="sheet-origin" aria-hidden="true" />
				<table
					ref={table}
					style={
						{
							zoom: scale,
							width: total + 52,
							"--sheet-zoom": scale,
						} as CSSProperties
					}
					role="grid"
					aria-label={collection.name}
					data-selection-kind={formatting.selection.kind}
					aria-rowcount={1048577}
					aria-colcount={16385}
				>
					<colgroup>
						<col className="sheet-row-number" />
						{before > 0 && <col style={{ width: before }} />}
						{columns.map((c, i) => (
							<col key={c} style={{ width: widths[i] }} />
						))}
						{after > 0 && <col style={{ width: after }} />}
					</colgroup>
					<thead>
						<tr>
							<th className="sheet-row-header" aria-label="Row" />
							{before > 0 && (
								<th className="sheet-column-spacer" aria-hidden="true" />
							)}
							{columns.map((c, i) => (
								<th key={c} aria-colindex={c + 2}>
									<button
										type="button"
										className="sheet-header-select"
										aria-label={"Select column " + XLSX.utils.encode_col(c)}
										aria-pressed={
											formatting.selection.kind === "column" &&
											formatting.selection.column === c
										}
										onClick={() => selectHeader("column", c)}
									>
										{XLSX.utils.encode_col(c)}
									</button>
									{resizeHandle("column", c, widths[i])}
								</th>
							))}
							{after > 0 && (
								<th className="sheet-column-spacer" aria-hidden="true" />
							)}
						</tr>
					</thead>
					<tbody>
						{rows.map((r, index) => (
							<Fragment key={r}>
								{spacer(
									layoutRows.offset(r) -
										layoutRows.offset(index ? rows[index - 1] + 1 : base),
								)}
								<tr
									data-sheet-row={r}
									aria-rowindex={r + 2}
									style={
										{
											"--sheet-row-height": `${layoutRows.height(r)}px`,
										} as CSSProperties
									}
								>
									<th className="sheet-row-header">
										<button
											type="button"
											className="sheet-header-select"
											aria-label={"Select row " + (r + 1)}
											aria-pressed={
												formatting.selection.kind === "row" &&
												formatting.selection.row === r
											}
											onClick={() => selectHeader("row", r)}
										>
											{r + 1}
										</button>
										{resizeHandle("row", r, layoutRows.height(r))}
									</th>
									{before > 0 && (
										<td className="sheet-column-spacer" aria-hidden="true" />
									)}
									{columns.map((c) => {
										const address = XLSX.utils.encode_cell({ r, c }),
											cell = sheet[address],
											edit = edits[address];
										const text =
											edit?.input ??
											(cell?.f && (hasEdits || cell.v === undefined)
												? "=" + cell.f
												: XLSX.utils.format_cell(cell || { t: "z" }));
										return (
											<td
												key={c}
												role="gridcell"
												aria-colindex={c + 2}
												data-sheet-column={c}
												tabIndex={selected === address ? 0 : -1}
												aria-label={`${address}: ${textFormat ? text : sheetFormula(text, collection.sheets)}`}
												aria-selected={formatting.includes(r, c)}
												style={formatting.css(r, c)}
												data-range-start={c === columns[0]}
												data-range-end={c === columns[columns.length - 1]}
												data-range-top={r === rows[0]}
												data-range-bottom={r === rows[rows.length - 1]}
												data-comment={!!(edit?.note ?? cell?.c?.length)}
												onClick={() => selectCell(address)}
												onDoubleClick={() => {
													selectCell(address);
													void editCell(address).catch(host.dialogs.error);
												}}
											>
												<span className="sheet-cell-content">
													{textFormat
														? text
														: sheetFormula(text, collection.sheets)}
												</span>
											</td>
										);
									})}
									{after > 0 && (
										<td className="sheet-column-spacer" aria-hidden="true" />
									)}
								</tr>
							</Fragment>
						))}
						{spacer(
							layoutRows.offset(base + count) -
								layoutRows.offset(
									rows.length ? rows[rows.length - 1] + 1 : base,
								),
						)}
					</tbody>
				</table>
			</div>
			{!cellEditor.props.visible && (
				<SheetTabs
					sheets={collection.sheets}
					selected={sheetName}
					disabled={collection.disabled}
					onSelect={selectSheet}
					onMove={collection.move}
					onDragReady={() => host.haptic?.()}
					onRename={() => {
						void collection
							.rename()
							.catch((error) => host.dialogs.error(error));
					}}
					onAdd={() => {
						try {
							collection.add();
						} catch (error) {
							void host.dialogs.error(error);
						}
					}}
				/>
			)}
			<SheetInputBar
				{...cellEditor.props}
				disabled={
					cellEditor.props.disabled || formatting.selection.kind !== "cell"
				}
			/>
		</div>
	);
}
