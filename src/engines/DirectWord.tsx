import wordFormattingActions from "../office/formatting/wordFormattingActions";
import { connectRecovery } from "../recovery/controller";
import { useEffect, useRef, useState, lazy, Suspense } from "react";
import { useHost } from "host/WorkspaceContext";
import { useActions, useSaveAction, type ActionId } from "host/actions";
import { toolbar } from "host/toolbar";
import type { DocumentActions } from "host/types";
import { Loading, Message } from "../App";
import { FrameSession } from "./frameSession";
import { createSessionSave } from "./saveSession";
import { connectQuickTools } from "./quickTools";
import { connectSelectionMenu } from "./selectionMenu";
import { wordReadOnlyReason } from "./wordPolicy";
import type { EditorState } from "./types";
import { chooseFontSize } from "./fontSize";

const WordPreview = lazy(() => import("../office/WordPreview"));
const initial: EditorState = {
	revision: 0,
	readOnly: true,
	busy: true,
	capabilities: {},
};

export default function DirectWord({ file }: { file: File }) {
	const host = useHost();
	const container = useRef<HTMLDivElement>(null);
	const session = useRef<FrameSession>(undefined);
	const saver = useRef<ReturnType<typeof createSessionSave>>(undefined);
	const [state, setState] = useState(initial);
	const [fallback, setFallback] = useState<ArrayBuffer>();
	const [reason, setReason] = useState("");
	const [error, setError] = useState("");
	useEffect(() => {
		let closed = false;
		let removeRecovery: (() => void) | undefined;
		let unsubscribe: (() => void) | undefined;
		let removeQuickTools: (() => void) | undefined;
		let removeSelectionMenu: (() => void) | undefined;
		void (async () => {
			const bytes = await file.arrayBuffer();
			const chrome = /(?:Chrome|Chromium)\/(\d+)/.exec(navigator.userAgent);
			const unavailable = host.input.readOnly
				? "This document is read-only."
				: chrome && +chrome[1] < 118
					? "Direct Word editing needs Android System WebView 118 or newer. This document is available as a preview."
					: await wordReadOnlyReason(bytes);
			if (closed) return;
			if (unavailable) {
				if (host.recovery)
					throw Error(
						`Your Word draft was kept, but cannot be opened: ${unavailable}`,
					);
				setReason(unavailable);
				setFallback(bytes);
				if (chrome && +chrome[1] < 118) void host.dialogs.error(unavailable);
				return;
			}
			const url = await host.assetUrl("engines/word.html");
			if (closed || !container.current) return;
			const frame = document.createElement("iframe");
			frame.title = "Word document";
			frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
			frame.referrerPolicy = "no-referrer";
			container.current.append(frame);
			const opened = new FrameSession(
				frame,
				url,
				{ name: file.name, bytes, readOnly: false, recovery: host.recovery },
				(id) => {
					void host.executeAction(id);
				},
				(error) => {
					if (!closed) void host.dialogs.error(error.message);
				},
			);
			session.current = opened;
			unsubscribe = opened.subscribe(() => setState(opened.getState()));
			await opened.ready;
			if (closed) return;
			saver.current = createSessionSave(opened, host);
			removeRecovery = connectRecovery(opened, host);
			removeQuickTools = connectQuickTools(opened, host);
			removeSelectionMenu = connectSelectionMenu(opened, host, frame);
			setState(opened.getState());
		})().catch((error) => {
			if (!closed) {
				if (host.recovery) void host.dialogs.error(error);
				removeQuickTools?.();
				removeSelectionMenu?.();
				session.current?.dispose();
				setError(error.message);
			}
		});
		return () => {
			closed = true;
			removeRecovery?.();
			removeQuickTools?.();
			removeSelectionMenu?.();
			unsubscribe?.();
			saver.current?.dispose();
			saver.current = undefined;
			session.current?.dispose();
			session.current = undefined;
		};
	}, [file, host]);
	useSaveAction(async (saveAs) => {
		if (fallback) throw Error(reason);
		return (await saver.current?.save(saveAs)) ?? false;
	});
	async function execute(id: ActionId, value?: unknown) {
		const current = session.current;
		if (
			!host.isActive() ||
			!current ||
			!current.getState().capabilities[id]?.enabled
		)
			return;
		await current.execute(id, value);
	}
	async function dialog(
		id: ActionId,
		getValue: (
			selection: unknown,
			isCurrent: () => boolean,
		) => Promise<unknown>,
	) {
		const current = session.current;
		if (
			!host.isActive() ||
			!current ||
			!current.getState().capabilities[id]?.enabled
		)
			return;
		const selection = await current.captureSelection();
		const isCurrent = () =>
			current === session.current &&
			host.isActive() &&
			selection.revision === current.getState().revision &&
			!current.getState().busy &&
			!!current.getState().capabilities[id]?.enabled;
		if (!isCurrent()) return;
		let value: unknown;
		try {
			value = await getValue(selection.value, isCurrent);
		} finally {
			if (isCurrent()) await current.restoreSelection(selection);
		}
		if (value != null && isCurrent()) await current.execute(id, value);
	}
	const actions: DocumentActions = {
		...wordFormattingActions(host, execute, dialog),
		"delete-object": async () => {
			const current = session.current;
			if (
				!host.isActive() ||
				!current?.getState().capabilities["delete-object"]?.enabled
			)
				return;
			const selection = await current.captureSelection();
			if (host.isActive() && current === session.current)
				await current.execute("delete-object", selection);
		},
		undo: () => execute("undo"),
		redo: () => execute("redo"),
		"zoom-in": () => execute("zoom-in"),
		"zoom-out": () => execute("zoom-out"),
		"fit-width": () => execute("fit-width"),
		"bullet-list": () => execute("bullet-list"),
		"numbered-list": () => execute("numbered-list"),
		"page-break": () => execute("page-break"),
		bold: () => execute("bold"),
		italic: () => execute("italic"),
		format: () =>
			dialog("format", (selection, isCurrent) =>
				chooseFontSize(host.dialogs, selection, isCurrent),
			),
		"object-layout": () =>
			dialog("object-layout", (selection) =>
				host.dialogs.select(
					"Image placement",
					[
						{ value: "inline", text: "Inline with text" },
						{ value: "square", text: "Wrap text" },
						{ value: "top-bottom", text: "Above and below text" },
						{ value: "behind", text: "Behind text" },
						{ value: "front", text: "In front of text" },
					],
					(selection as { placement?: string })?.placement,
				),
			),
		"text-color": () =>
			dialog("text-color", (selection) =>
				host.dialogs.color(
					(selection as { color?: string })?.color || "#202020",
				),
			),
		"insert-table": () =>
			dialog("insert-table", async () => {
				const result = await host.dialogs.fields("Insert table", [
					{ id: "rows", name: "Rows", type: "number", value: 2 },
					{ id: "cols", name: "Columns", type: "number", value: 2 },
				]);
				if (!result) return null;
				const rows = Number(result.rows),
					cols = Number(result.cols);
				if (![rows, cols].every((n) => Number.isInteger(n) && n > 0 && n <= 20))
					throw Error("Enter 1–20 rows and columns.");
				return { rows, cols };
			}),
		image: () =>
			dialog("image", async () => {
				const input = await host.dialogs.pickFile("Insert image");
				if (!input) return null;
				const image = await host.readFile(input);
				if (
					!/\.(png|jpe?g)$/i.test(image.name) ||
					image.size > 10 * 1024 * 1024
				)
					throw Error("Choose a PNG or JPEG image smaller than 10 MB.");
				const bytes = await image.arrayBuffer();
				const header = new Uint8Array(bytes, 0, Math.min(8, bytes.byteLength));
				const png = [137, 80, 78, 71, 13, 10, 26, 10].every(
					(byte, i) => header[i] === byte,
				);
				const jpeg =
					header[0] === 255 && header[1] === 216 && header[2] === 255;
				if (!png && !jpeg) throw Error("Choose a valid PNG or JPEG image.");
				const src = await new Promise<string>((resolve, reject) => {
					const reader = new FileReader();
					reader.onload = () => resolve(String(reader.result));
					reader.onerror = () => reject(Error("Cannot read this image."));
					// SAF files may have no MIME type. The engine uses it for media part names.
					reader.readAsDataURL(
						new Blob([bytes], { type: png ? "image/png" : "image/jpeg" }),
					);
				});
				const size = await new Promise<{ width: number; height: number }>(
					(resolve, reject) => {
						const img = new Image();
						img.onload = () => {
							const scale = Math.min(1, 400 / img.naturalWidth);
							resolve({
								width: img.naturalWidth * scale,
								height: img.naturalHeight * scale,
							});
						};
						img.onerror = () => reject(Error("Cannot open this image."));
						img.src = src;
					},
				);
				return { src, size };
			}),
		find: () =>
			dialog("find", () =>
				host.dialogs.prompt("Find document text", "", "search"),
			),
		previous: () => execute("previous"),
		next: () => execute("next"),
		"document-info": () =>
			host.dialogs.error(
				reason ||
					"Word document. Direct editing supports paragraphs, basic formatting, lists, tables, images and page breaks. Comments and advanced document features are read-only in this version.",
			),
	};
	const presentation = Object.fromEntries(
		Object.entries(state.capabilities)
			.filter(([id]) => !["undo", "redo", "fit-width"].includes(id))
			.map(([id, capability]) => [
				id,
				{
					disabled: !capability.enabled,
					pressed: capability.selected,
					...(id === "image" ? { order: 17 } : {}),
					...(id === "format"
						? {
								label:
									state.fontSize == null
										? "Font size: mixed"
										: `Font size: ${state.fontSize} pt`,
								value: state.fontSize == null ? "—" : String(state.fontSize),
								order: 2,
							}
						: {}),
				},
			]),
	);
	useActions(
		actions,
		!fallback && !error
			? toolbar(presentation as Parameters<typeof toolbar>[0], state.busy)
			: {},
		!fallback && !error,
	);
	useActions({ "document-info": actions["document-info"] }, {}, !!fallback);
	if (error) return <Message text={error} />;
	return (
		<div
			className="direct-editor"
			ref={container}
			aria-busy={!fallback && state.busy}
		>
			{fallback ? (
				<Suspense fallback={<Loading />}>
					<WordPreview bytes={fallback} />
				</Suspense>
			) : (
				state.busy && <Loading />
			)}
		</div>
	);
}
