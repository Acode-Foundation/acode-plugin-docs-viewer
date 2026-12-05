import { recoveryValue, useRecovery } from "../recovery/controller";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useActions, useSaveAction } from "host/actions";
import { toolbar } from "host/toolbar";
import { Loading, Message } from "../App";
import Icon from "components/Icon";
import { useHost } from "host/WorkspaceContext";
import { directEditingSupported, extension } from "host/compatibility";
import { readTextModel, type OfficeTextModel, type RunEdit } from "./textModel";
import { useHistory } from "./useHistory";
import TextEditor from "./TextEditor";
import { createPreviewCache } from "./previewCache";
import { deviceGates } from "../engines/deviceGates";
const DirectOffice = lazy(() => import("../engines/DirectOffice"));
const ReadonlyOffice = lazy(() => import("./ReadonlyOffice"));
const WordPreview = lazy(() => import("./WordPreview"));
const SlidePreview = lazy(() => import("./SlidePreview"));
const Spreadsheet = lazy(() => import("./Spreadsheet"));
const DirectWord = lazy(() => import("../engines/DirectWord"));
const spreadsheets = ["xlsx", "xls", "ods", "csv", "tsv"];
export default function OfficeDocument({ file }: { file: File }) {
	const ext = extension(file.name);
	if (
		(ext === "xlsx" && deviceGates.sheets) ||
		(ext === "pptx" && deviceGates.slides && directEditingSupported())
	)
		return (
			<Suspense fallback={<Loading />}>
				<DirectOffice
					file={file}
					kind={ext === "xlsx" ? "sheets" : "slides"}
					fallback={
						<ReadonlyOffice
							file={file}
							kind={ext === "xlsx" ? "sheets" : "slides"}
						/>
					}
				/>
			</Suspense>
		);
	if (ext === "docx")
		return (
			<Suspense fallback={<Loading />}>
				<DirectWord file={file} />
			</Suspense>
		);
	if (spreadsheets.includes(ext))
		return (
			<Suspense fallback={<div className="docs-state">Opening workbook…</div>}>
				<Spreadsheet file={file} />
			</Suspense>
		);
	if (["docx", "dotx", "pptx", "ppsx", "potx"].includes(ext))
		return (
			<TextDocument
				file={file}
				kind={["docx", "dotx"].includes(ext) ? "word" : "slides"}
			/>
		);
	return (
		<div className="docs-state" role="status">
			<Icon name="info" size={34} />
			<h2>Convert this document first</h2>
			<p>
				The offline editor supports DOCX, PPTX, PDF, XLSX, XLS, ODS, CSV, and
				TSV. Convert {ext.toUpperCase()} files to DOCX, PPTX, or PDF in Word,
				PowerPoint, or LibreOffice, then open the converted file here.
			</p>
		</div>
	);
}
function TextDocument({ file, kind }: { file: File; kind: "word" | "slides" }) {
	const host = useHost();
	const [model, setModel] = useState<OfficeTextModel>();
	const [bytes, setBytes] = useState<ArrayBuffer>();
	const [view, setView] = useState<"preview" | "edit">("preview");
	const [selected, setSelected] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const alive = useRef(true),
		lock = useRef(false);
	const recovered = useRef(
		recoveryValue<{
			edits: Record<string, RunEdit>;
			saved: Record<string, RunEdit>;
		}>(host.recovery, "office-text"),
	).current;
	const history = useHistory<Record<string, RunEdit>>(
		recovered?.edits || {},
		recovered?.saved || {},
	);
	useRecovery(
		"office-text",
		() => ({ edits: history.value, saved: history.saved }),
		[history.value, history.saved],
		!!model,
		history.dirty,
	);
	const [previewRevision, setPreviewRevision] = useState(
		recovered ? undefined : history.value,
	);
	const serialize = useMemo(() => model && createPreviewCache(model), [model]);
	const updating = view === "preview" && previewRevision !== history.value;
	useEffect(() => {
		alive.current = true;
		file
			.arrayBuffer()
			.then(async (bytes) => {
				const model = await readTextModel(bytes, kind);
				if (alive.current) {
					setModel(model);
					setBytes(bytes);
					setSelected(model.runs[0]?.id || "");
				}
			})
			.catch((error) => {
				if (alive.current) setError(error.message);
			});
		return () => {
			alive.current = false;
		};
	}, [file, kind]);
	useEffect(() => host.setDirty(history.dirty), [host, history.dirty]);
	useEffect(() => {
		if (view !== "preview" || !serialize || previewRevision === history.value)
			return;
		let cancelled = false;
		let timer: ReturnType<typeof setTimeout>;
		// Paint the selected mode and progress before starting archive work.
		const frame = requestAnimationFrame(() => {
			timer = setTimeout(() => {
				void serialize(history.value)
					.then((output) => {
						if (cancelled) return;
						setBytes(output);
						setPreviewRevision(history.value);
					})
					.catch((error) => {
						if (cancelled) return;
						setView("edit");
						void host.dialogs.error(error);
					});
			}, 0);
		});
		return () => {
			cancelled = true;
			cancelAnimationFrame(frame);
			clearTimeout(timer);
		};
	}, [view, serialize, history.value, previewRevision, host]);
	async function run<T>(job: () => Promise<T>) {
		if (lock.current) return;
		lock.current = true;
		setBusy(true);
		try {
			return await job();
		} finally {
			lock.current = false;
			if (alive.current) setBusy(false);
		}
	}
	const readOnly = !!host.input.readOnly || !!model?.readOnlyReason;
	async function save(saveAs = false) {
		return (
			(await run(async () => {
				if (!model || !serialize) return false;
				if (readOnly)
					throw Error(model.readOnlyReason || "This document is read-only.");
				const snapshot = history.value;
				const saved = await host.save(() => serialize(snapshot), saveAs);
				if (saved && alive.current) {
					host.setDirty(history.markSaved(snapshot));
				}
				return !!saved && alive.current;
			})) ?? false
		);
	}
	useSaveAction(save);
	async function find() {
		if (!model) return;
		const query = await host.dialogs.prompt("Find document text", "", "search");
		if (!query) return;
		const runs = model.runs.filter((run) =>
			(history.value[run.id]?.text ?? run.text)
				.toLowerCase()
				.includes(query.toLowerCase()),
		);
		if (!runs.length) {
			await host.dialogs.error("No matches found.");
			return;
		}
		const id = await host.dialogs.select(
			"Search results",
			runs.map((run) => ({
				value: run.id,
				text: run.section,
				subText: (history.value[run.id]?.text ?? run.text).slice(0, 160),
			})),
		);
		if (id) {
			setSelected(id);
			setView("edit");
		}
	}
	useActions(
		{
			preview: () => {
				if (model && !busy && view !== "preview") setView("preview");
			},
			"edit-text": () => {
				if (model && !busy && !readOnly && view !== "edit") setView("edit");
			},
			undo: () => {
				if (!busy && !readOnly) history.undo();
			},
			redo: () => {
				if (!busy && !readOnly) history.redo();
			},
			find,
			"document-info": () =>
				host.dialogs.error(
					model?.readOnlyReason ||
						(kind === "word" ? "Word document" : "PowerPoint presentation"),
				),
		},
		model && bytes && !error
			? toolbar(
					{
						find: {},
					},
					busy,
				)
			: {},
	);
	if (error) return <Message text={error} />;
	if (!model || !bytes) return <Loading />;
	return (
		<div className="docs-body">
			{view === "edit" && (
				<TextEditor
					model={model}
					edits={history.value}
					disabled={readOnly || busy}
					selected={selected}
					onSelect={setSelected}
					onEdit={(id, edit) => {
						const original = model.runs.find((run) => run.id === id);
						const next = { ...history.value };
						if (
							original &&
							!edit.comment &&
							["text", "bold", "italic", "color", "fontSize"].every(
								(key) =>
									edit[key as keyof RunEdit] ===
									original[key as keyof typeof original],
							)
						)
							delete next[id];
						else next[id] = edit;
						history.change(next);
					}}
				/>
			)}
			<div
				className="office-preview"
				hidden={view !== "preview"}
				aria-busy={updating}
			>
				{updating && (
					<div className="preview-progress" role="status">
						<span className="spinner" />
						Updating preview…
					</div>
				)}
				<div
					className="office-preview-content"
					style={{ visibility: updating ? "hidden" : undefined }}
				>
					<Suspense fallback={<Loading />}>
						{kind === "word" ? (
							<WordPreview
								bytes={bytes}
								active={view === "preview" && !updating}
							/>
						) : (
							<SlidePreview
								bytes={bytes}
								active={view === "preview" && !updating}
							/>
						)}
					</Suspense>
				</div>
			</div>
		</div>
	);
}
