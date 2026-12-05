import { useHost } from "host/WorkspaceContext";
import { useActions } from "host/actions";
import { toolbar } from "host/toolbar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PdfAnnotation, PdfTextPlacement } from "types/pdf";
import createPdfAnnotationDefaults, {
	updatePdfAnnotationDefaults,
} from "./lib/pdfAnnotationDefaults";
import {
	getPdfPageRotation,
	getRotatedPageSize,
	toRotatedBox,
	toUnrotatedBox,
} from "./lib/pdfCoordinates";
import preparePdfImageAnnotation, {
	createPdfImagePlacement,
} from "./lib/pdfImageAnnotation";
import { getNearestPageId } from "./lib/pdfPageOrganizer";
import {
	createAnnotationId,
	type PdfSessionAction,
} from "./lib/pdfSessionReducer";
import duplicatePdfAnnotation from "./lib/pdfAnnotationDuplicate";
import { recolorSignatureImage } from "./lib/pdfSignature";
import fitPdfText, { scalePdfTextBox } from "./lib/pdfTextLayout";
import { createSearchText, findPdfText } from "./lib/pdfSearch";
import PdfPageOrganizer from "./PdfPageOrganizer";
import PdfViewer, { type PdfViewerHandle } from "./PdfViewer";
import SignatureDialog, { createTypedSignature } from "./SignatureDialog";
import type usePdfSession from "./usePdfSession";

interface PdfWorkspaceProps {
	pdf: ReturnType<typeof usePdfSession>;
	currentPageId: string;
	onCurrentPageId(pageId: string): void;
}
export default function PdfWorkspace({
	pdf,
	currentPageId,
	onCurrentPageId,
}: PdfWorkspaceProps) {
	const host = useHost();
	const [zoom, setZoom] = useState(pdf.recoveryView.zoom);
	useEffect(() => {
		pdf.updateRecoveryView({ zoom, page: currentPageId });
	}, [zoom, currentPageId]);
	const [organizerOpen, setOrganizerOpen] = useState(false);
	const [signatureOpen, setSignatureOpen] = useState(false);
	const [defaults, setDefaults] = useState(createPdfAnnotationDefaults);
	const [working, setWorking] = useState(false);
	const viewerRef = useRef<PdfViewerHandle>(null);
	const previousPages = useRef(pdf.session.pages);
	const latest = useRef(pdf.session);
	latest.current = pdf.session;
	const search = useRef({ query: "", pages: [] as string[], index: -1 });
	const documents = useMemo(
		() =>
			new Map(
				Array.from(pdf.loaded?.sources ?? [], ([id, source]) => [
					id,
					source.document,
				]),
			),
		[pdf.loaded?.sources],
	);
	const readOnly = !!pdf.loaded?.source.viewOnlyReason || !!host.input.readOnly;
	const busy = !!pdf.phase || working;
	const selected =
		pdf.session.activeTool === "select"
			? pdf.session.annotations.find(
					(a) => a.id === pdf.session.selectedAnnotationId,
				)
			: undefined;
	const selectedPage = pdf.session.pages.find((p) => p.id === selected?.pageId);
	const index = pdf.session.pages.findIndex((p) => p.id === currentPageId);
	const tool =
		pdf.session.activeTool === "pen" ? "ink" : pdf.session.activeTool;
	const navigate = useCallback(
		(id: string) => {
			if (!id) return;
			onCurrentPageId(id);
			host.root
				.querySelector<HTMLElement>(`[data-page-id="${CSS.escape(id)}"]`)
				?.scrollIntoView({ behavior: "smooth", block: "start" });
		},
		[host, onCurrentPageId],
	);
	useEffect(() => {
		const id = getNearestPageId(
			previousPages.current,
			pdf.session.pages,
			currentPageId,
		);
		previousPages.current = pdf.session.pages;
		if (id !== currentPageId) onCurrentPageId(id);
	}, [currentPageId, pdf.session.pages, onCurrentPageId]);
	const dispatch = useCallback(
		(action: PdfSessionAction) => {
			if (
				action.type === "add-annotation" ||
				action.type === "update-annotation"
			)
				setDefaults((d) => updatePdfAnnotationDefaults(d, action.annotation));
			pdf.dispatch(action);
		},
		[pdf.dispatch],
	);
	async function editable(job: () => unknown | Promise<unknown>) {
		if (busy) return;
		if (readOnly)
			throw Error(
				pdf.loaded?.source.viewOnlyReason || "This document is read-only.",
			);
		await job();
	}
	function change(next: PdfAnnotation) {
		dispatch({ type: "update-annotation", annotation: next });
	}
	async function requestText(placement: PdfTextPlacement) {
		if (busy || readOnly || host.dialogs.busy) return;
		const text = await host.dialogs.prompt("Add text", "", "textarea", {
			required: true,
		});
		if (!text || !host.isActive()) return;
		const page = latest.current.pages.find((p) => p.id === placement.pageId);
		if (!page) return;
		const size = getRotatedPageSize(page, placement.rotation);
		const box = toUnrotatedBox(
			fitPdfText({
				fontSize: defaults.text.fontSize,
				pageHeight: size.height,
				pageWidth: size.width,
				position: placement.point,
				text,
			}).box,
			placement.rotation,
		);
		dispatch({
			type: "add-annotation",
			activateSelect: true,
			annotation: {
				...box,
				id: createAnnotationId(),
				kind: "text",
				pageId: page.id,
				color: defaults.text.color,
				fontSize: defaults.text.fontSize,
				text,
			},
		});
	}
	async function color() {
		const kind = selected?.kind || (tool === "select" ? "text" : tool);
		if (kind === "image" || !(kind in defaults)) return;
		const value = await host.dialogs.color(
			selected && selected.kind !== "image"
				? selected.color
				: defaults[kind as keyof typeof defaults].color,
		);
		if (!value || !host.isActive()) return;
		if (selected && selected.kind !== "image") {
			const imageDataUrl =
				selected.kind === "signature"
					? await recolorSignatureImage(selected.imageDataUrl, value)
					: undefined;
			if (!latest.current.annotations.includes(selected) || !host.isActive())
				return;
			change(
				selected.kind === "signature"
					? { ...selected, color: value, imageDataUrl: imageDataUrl! }
					: { ...selected, color: value },
			);
		} else {
			setDefaults({
				...defaults,
				[kind]: { ...defaults[kind as keyof typeof defaults], color: value },
			});
			if (kind === "ink")
				pdf.dispatch({
					type: "update-ink-session-style",
					color: value,
					width: defaults.ink.width,
				});
		}
	}
	async function settings() {
		const kind = selected?.kind || tool;
		const session = latest.current;
		const current = () => host.isActive() && latest.current === session;
		if (kind === "ink") {
			const width = await host.dialogs.select(
				"Pen width",
				[2, 4, 8].map((n) => ({ value: String(n), text: `${n} pt` })),
				String(selected?.kind === "ink" ? selected.width : defaults.ink.width),
			);
			if (!width || !current()) return;
			const size = Number(width) as 2 | 4 | 8;
			if (
				size ===
				(selected?.kind === "ink" ? selected.width : defaults.ink.width)
			)
				return;
			if (selected?.kind === "ink") change({ ...selected, width: size });
			else {
				setDefaults({ ...defaults, ink: { ...defaults.ink, width: size } });
				pdf.dispatch({
					type: "update-ink-session-style",
					color: defaults.ink.color,
					width: size,
				});
			}
		} else if (kind === "text") {
			const answer = await host.dialogs.prompt(
				"Text size (6–144 pt)",
				String(
					selected?.kind === "text"
						? selected.fontSize
						: defaults.text.fontSize,
				),
				"number",
				{ test: (value: string) => Number(value) >= 6 && Number(value) <= 144 },
			);
			if (answer === null || !current()) return;
			const size = Number(answer);
			if (!Number.isFinite(size) || size < 6 || size > 144)
				throw Error("Choose a text size between 6 and 144 pt.");
			if (
				size ===
				(selected?.kind === "text" ? selected.fontSize : defaults.text.fontSize)
			)
				return;
			if (selected?.kind === "text" && selectedPage) {
				const rotation = getPdfPageRotation(selectedPage);
				const scaled = scalePdfTextBox(
					toRotatedBox(selected, rotation),
					selected.fontSize,
					size,
				);
				change({
					...selected,
					...toUnrotatedBox(scaled.box, rotation),
					fontSize: scaled.fontSize,
				});
			} else
				setDefaults({
					...defaults,
					text: { ...defaults.text, fontSize: size },
				});
		}
	}
	async function editAnnotation() {
		if (selected?.kind !== "text" || !selectedPage) return;
		const text = await host.dialogs.prompt(
			"Edit text",
			selected.text,
			"textarea",
		);
		if (text === null || !latest.current.annotations.includes(selected)) return;
		const rotation = getPdfPageRotation(selectedPage),
			box = toRotatedBox(selected, rotation),
			size = getRotatedPageSize(selectedPage, rotation);
		const layout = fitPdfText({
			fontSize: selected.fontSize,
			maxWidth: box.width,
			pageHeight: size.height,
			pageWidth: size.width,
			position: box,
			text,
		});
		change({ ...selected, ...toUnrotatedBox(layout.box, rotation), text });
	}
	async function find() {
		const query = await host.dialogs.prompt(
			"Find in PDF",
			search.current.query,
			"search",
		);
		if (!query) return;
		setWorking(true);
		try {
			const pages: Array<{ pageId: string; text: string }> = [];
			for (const state of latest.current.pages) {
				if (!host.isActive()) return;
				const page = await documents
					.get(state.sourceId)
					?.getPage(state.sourceIndex + 1);
				const content = await page?.getTextContent();
				pages.push({
					pageId: state.id,
					text:
						createSearchText(
							(content?.items as Array<{ str?: string; hasEOL?: boolean }>) ||
								[],
						) +
						" " +
						latest.current.annotations
							.filter((a) => a.pageId === state.id && a.kind === "text")
							.map((a) => (a.kind === "text" ? a.text : ""))
							.join(" "),
				});
			}
			const results = findPdfText(pages, query);
			search.current = { query, pages: results.map((r) => r.pageId), index: 0 };
			if (!results.length) {
				await host.dialogs.error("No matches found.");
				return;
			}
			const result = await host.dialogs.select(
				"Search results",
				results.map((r, i) => ({
					value: String(i),
					text: `Page ${latest.current.pages.findIndex((p) => p.id === r.pageId) + 1}`,
					subText: pages
						.find((p) => p.pageId === r.pageId)
						?.text.slice(Math.max(0, r.start - 30), r.end + 70),
				})),
			);
			if (result !== null) {
				search.current.index = Number(result);
				navigate(results[Number(result)].pageId);
			}
		} finally {
			setWorking(false);
		}
	}
	function nextMatch(delta: number) {
		const state = search.current;
		state.pages = state.pages.filter((id) =>
			latest.current.pages.some((p) => p.id === id),
		);
		if (!state.pages.length) return find();
		state.index =
			(state.index + delta + state.pages.length) % state.pages.length;
		navigate(state.pages[state.index]);
	}
	async function add(kind: "image" | "pdf" | "image-pages") {
		const input = await host.dialogs.pickFile(
			kind === "pdf" ? "Add PDF pages" : "Choose image",
		);
		if (!input) return;
		const file = await host.readFile(input);
		if (!host.isActive()) return;
		if (kind === "pdf") await pdf.addPdfPages([file], currentPageId);
		else if (kind === "image-pages")
			await pdf.addImagePages([file], currentPageId);
		else {
			setWorking(true);
			try {
				const image = await preparePdfImageAnnotation(file);
				const page = latest.current.pages.find((p) => p.id === currentPageId);
				if (page && host.isActive())
					dispatch({
						type: "add-annotation",
						activateSelect: true,
						annotation: {
							...createPdfImagePlacement(page, image),
							id: createAnnotationId(),
							imageDataUrl: image.imageDataUrl,
							kind: "image",
							pageId: page.id,
						},
					});
			} finally {
				setWorking(false);
			}
		}
	}
	function placeSignature(imageDataUrl: string, color: `#${string}`) {
		dispatch({
			type: "add-annotation",
			activateSelect: true,
			annotation: {
				id: createAnnotationId(),
				kind: "signature",
				pageId: currentPageId,
				color,
				imageDataUrl,
				x: 0.3,
				y: 0.72,
				width: 0.4,
				height: 0.12,
			},
		});
	}
	useActions(
		{
			undo: () => editable(() => pdf.dispatch({ type: "undo" })),
			redo: () => editable(() => pdf.dispatch({ type: "redo" })),
			find,
			"find-next": () => nextMatch(1),
			"find-previous": () => nextMatch(-1),
			previous: () => navigate(pdf.session.pages[Math.max(0, index - 1)]?.id),
			next: () =>
				navigate(
					pdf.session.pages[Math.min(pdf.session.pages.length - 1, index + 1)]
						?.id,
				),
			"go-to": async () => {
				const value = await host.dialogs.prompt(
					`Page (1–${pdf.session.pages.length})`,
					String(index + 1),
					"number",
				);
				if (value) {
					const page = pdf.session.pages[Number(value) - 1];
					if (!page) throw Error("Enter a valid page number.");
					navigate(page.id);
				}
			},
			"zoom-in": () => viewerRef.current?.zoomBy(25),
			"zoom-out": () => viewerRef.current?.zoomBy(-25),
			"fit-width": () => viewerRef.current?.zoomTo(100),
			select: () => pdf.dispatch({ type: "set-tool", tool: "select" }),
			highlight: () =>
				editable(() => pdf.dispatch({ type: "set-tool", tool: "highlight" })),
			pen: () =>
				editable(() => pdf.dispatch({ type: "set-tool", tool: "pen" })),
			text: () =>
				editable(() => pdf.dispatch({ type: "set-tool", tool: "text" })),
			signature: () =>
				editable(async () => {
					const mode = await host.dialogs.select("Signature", [
						{ value: "draw", text: "Draw signature" },
						{ value: "type", text: "Type signature" },
					]);
					if (mode === "draw") setSignatureOpen(true);
					if (mode === "type") {
						const value = await host.dialogs.prompt("Signature", "", "text", {
							required: true,
						});
						if (value) {
							const image = createTypedSignature(
								value,
								defaults.signature.color,
							);
							if (image) placeSignature(image, defaults.signature.color);
						}
					}
				}),
			image: () => editable(() => add("image")),
			"merge-pdf": () => editable(() => add("pdf")),
			"image-pages": () => editable(() => add("image-pages")),
			"annotation-color": () => editable(color),
			"tool-settings": () => editable(settings),
			"edit-annotation": () => editable(editAnnotation),
			"duplicate-annotation": () =>
				editable(() => {
					if (selected && selectedPage)
						dispatch({
							type: "add-annotation",
							activateSelect: true,
							annotation: duplicatePdfAnnotation(
								selected,
								selectedPage,
								createAnnotationId(),
							),
						});
				}),
			"delete-annotation": () =>
				editable(() => {
					if (selected)
						pdf.dispatch({
							type: "delete-annotation",
							annotationId: selected.id,
						});
				}),
			"organize-pages": () => {
				pdf.dispatch({ type: "select-pages", pageIds: [currentPageId] });
				setOrganizerOpen(true);
			},
			"blank-page": () => editable(() => pdf.addBlankPage(currentPageId)),
			"rotate-left": () =>
				editable(() =>
					pdf.dispatch({
						type: "rotate-pages",
						pageIds: [currentPageId],
						direction: "left",
					}),
				),
			"rotate-right": () =>
				editable(() =>
					pdf.dispatch({
						type: "rotate-pages",
						pageIds: [currentPageId],
						direction: "right",
					}),
				),
			"delete-page": () =>
				editable(() =>
					pdf.dispatch({ type: "delete-pages", pageIds: [currentPageId] }),
				),
			"document-info": () =>
				host.dialogs.error(
					pdf.loaded?.source.viewOnlyReason ||
						`${pdf.session.pages.length} pages`,
				),
			cancel: pdf.cancel,
		},
		toolbar(
			{
				select: { pressed: tool === "select" },
				highlight: { pressed: tool === "highlight", disabled: readOnly },
				pen: { pressed: tool === "ink", disabled: readOnly },
				text: { pressed: tool === "text", disabled: readOnly },
				signature: { disabled: readOnly },
				image: { disabled: readOnly },
				"annotation-color": {
					disabled: readOnly || selected?.kind === "image",
				},
				...(["ink", "text"].includes(selected?.kind || tool)
					? {
							"tool-settings": {
								disabled: readOnly,
								label:
									(selected?.kind || tool) === "ink"
										? "Pen width"
										: "Text size",
							},
						}
					: {}),
				...(selected
					? {
							"edit-annotation": {
								disabled: readOnly || selected.kind !== "text",
							},
							"duplicate-annotation": { disabled: readOnly },
							...(!readOnly ? { "delete-annotation": {} } : {}),
						}
					: {}),
				"organize-pages": {},
				find: {},
				previous: { disabled: index <= 0 },
				"go-to": { label: `Page ${index + 1}/${pdf.session.pages.length}` },
				next: { disabled: index >= pdf.session.pages.length - 1 },
				"zoom-in": {},
				"zoom-out": {},
			},
			busy,
		),
	);
	return (
		<main className="pdf-workspace">
			<PdfViewer
				initialScroll={pdf.recoveryView}
				annotationDefaults={defaults}
				viewerRef={viewerRef}
				currentPageId={currentPageId}
				disabled={readOnly || busy}
				documents={documents}
				session={pdf.session}
				zoom={zoom}
				dispatch={dispatch}
				onCurrentPage={(id) => {
					if (!organizerOpen) onCurrentPageId(id);
				}}
				onRequestText={(placement) => {
					void requestText(placement).catch(host.dialogs.error);
				}}
				onToolHint={() => {}}
				onZoom={setZoom}
			/>
			<PdfPageOrganizer
				currentPageId={currentPageId}
				disabled={readOnly || busy}
				documents={documents}
				open={organizerOpen}
				session={pdf.session}
				dispatch={pdf.dispatch}
				onClose={() => {
					setOrganizerOpen(false);
					pdf.dispatch({ type: "select-pages", pageIds: [] });
				}}
				onCurrentPageId={navigate}
			/>
			<SignatureDialog
				initialColor={defaults.signature.color}
				open={signatureOpen}
				onClose={() => setSignatureOpen(false)}
				onCreate={(image, color) => {
					placeSignature(image, color);
					setSignatureOpen(false);
				}}
			/>
		</main>
	);
}
