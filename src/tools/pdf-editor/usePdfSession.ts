import { recoveryValue, useRecovery } from "../../recovery/controller";
import { createDocumentFile } from "../../lib/documentFile";
import type { PdfSessionState } from "types/pdf";
import { useSaveAction } from "host/actions";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useHost } from "host/WorkspaceContext";
import type { PdfPageState } from "types/pdf";
import loadPdfDocument, {
	destroyPdfSources,
	loadAddedPdfSource,
	type LoadedPdfDocument,
	type LoadedPdfSource,
} from "./lib/pdfEngine";
import pdfSessionReducer, {
	createPdfSession,
	type PdfSessionAction,
} from "./lib/pdfSessionReducer";
import createBlankPagePdf, { getBlankPageSize } from "./lib/pdfBlankPage";
import createImagePagesPdf from "./lib/pdfImageImport";
import exportPdf from "./lib/pdfExportService";
import { configurePdfAssets } from "./lib/pdfAssetPaths";
import pdfRules from "./lib/pdfRules";
export interface PdfRecovery {
	session: PdfSessionState;
	sources: { id: string; file: Blob; name: string }[];
	view: {
		zoom: number;
		page: string;
		left: number;
		top: number;
		offset?: { x: number; y: number };
	};
}
export default function usePdfSession(file: File) {
	const host = useHost();
	const recovered = useRef(
		recoveryValue<PdfRecovery>(host.recovery, "pdf"),
	).current;
	const recoveryView = useRef(
		recovered?.view || { zoom: 100, page: "", left: 0, top: 0 },
	);
	const [loaded, setLoaded] = useState<LoadedPdfDocument>();
	const [session, rawDispatch] = useReducer(
		pdfSessionReducer,
		[],
		createPdfSession,
	);
	const [phase, setPhase] = useState<string>();
	const [error, setError] = useState("");
	const lifetime = useRef({ alive: true });
	const sources = useRef(new Map<string, LoadedPdfSource>());
	const operation = useRef<AbortController | undefined>(undefined);
	const state = useRef(session);
	state.current = session;
	const busy = useRef(false);
	function rememberView() {
		const scroll = host.root.querySelector<HTMLElement>(".pdf-viewer__scroll");
		const pages = host.root.querySelector<HTMLElement>(".pdf-viewer__pages");
		if (scroll?.clientWidth && scroll.clientHeight) {
			const matrix = pages
				? new DOMMatrixReadOnly(getComputedStyle(pages).transform)
				: undefined;
			Object.assign(recoveryView.current, {
				left: scroll.scrollLeft,
				top: scroll.scrollTop,
				offset: { x: matrix?.m41 || 0, y: matrix?.m42 || 0 },
			});
		}
		return recoveryView.current;
	}
	useEffect(() => {
		host.root.addEventListener("scroll", rememberView, true);
		return () => host.root.removeEventListener("scroll", rememberView, true);
	}, [host]);
	useRecovery(
		"pdf",
		() => ({
			session: {
				...state.current,
				past: [],
				future: [],
				inkSession: undefined,
			},
			sources: [...sources.current.values()].map((source) => ({
				id: source.id,
				file: source.file,
				name: source.name,
			})),
			view: { ...rememberView() },
		}),
		[session.pages, session.annotations, session.savedContent],
		!!loaded,
		session.dirty,
	);
	const dispatch = useCallback(
		(action: PdfSessionAction) => {
			if (
				!busy.current &&
				!host.input.readOnly &&
				!loaded?.source.viewOnlyReason
			)
				rawDispatch(action);
			else if (
				["select-pages", "select-annotation", "set-tool"].includes(action.type)
			)
				rawDispatch(action);
		},
		[host.input.readOnly, loaded],
	);
	const cancel = useCallback(() => operation.current?.abort(), []);
	useEffect(() => {
		const life = { alive: true };
		lifetime.current = life;
		configurePdfAssets(host.baseUrl);
		setPhase("opening");
		busy.current = true;
		const load = loadPdfDocument(file).then(async (loaded) => {
			try {
				for (const saved of recovered?.sources || []) {
					if (saved.id === loaded.primarySourceId) continue;
					const added = await loadAddedPdfSource(
						createDocumentFile([saved.file], saved.name),
					);
					added.source.id = saved.id;
					loaded.sources.set(saved.id, added.source);
				}
				if (
					recovered &&
					recovered.session.pages.some(
						(page) => !loaded.sources.has(page.sourceId),
					)
				)
					throw Error(
						"A recovered PDF page is missing its source. The draft has been kept.",
					);
				return { loaded, annotations: [] };
			} catch (error) {
				await destroyPdfSources(loaded.sources.values());
				throw error;
			}
		});
		load
			.then(async (result) => {
				if (!life.alive) {
					await destroyPdfSources(result.loaded.sources.values());
					return;
				}
				sources.current = result.loaded.sources;
				setLoaded(result.loaded);
				rawDispatch(
					recovered
						? { type: "restore", snapshot: recovered.session }
						: {
								type: "reset",
								pages: result.loaded.pages,
								annotations: result.annotations,
								unsaved: !host.input.uri,
							},
				);
			})
			.catch((error) => {
				if (life.alive) {
					setError(error.message);
					if (recovered) void host.dialogs.error(error);
				}
			})
			.finally(() => {
				if (life.alive) {
					setPhase(undefined);
					busy.current = false;
				}
			});
		return () => {
			life.alive = false;
			cancel();
			void destroyPdfSources(sources.current.values());
			sources.current = new Map();
		};
	}, [file, host, cancel]);
	useEffect(() => {
		if (loaded) host.setDirty(session.dirty);
	}, [session.dirty, host, loaded]);
	const run = useCallback(
		async <T>(
			label: string,
			job: (signal: AbortSignal) => Promise<T>,
		): Promise<T | undefined> => {
			if (busy.current) return;
			busy.current = true;
			const controller = new AbortController();
			operation.current = controller;
			setError("");
			setPhase(label);
			try {
				return await job(controller.signal);
			} catch (error) {
				if (
					lifetime.current.alive &&
					!(error instanceof Error && error.name === "AbortError")
				)
					await host.dialogs.error(error);
			} finally {
				if (operation.current === controller) operation.current = undefined;
				busy.current = false;
				if (lifetime.current.alive) setPhase(undefined);
			}
		},
		[host],
	);
	const bytes = useCallback(
		async (signal: AbortSignal, pages = state.current.pages) => {
			if (!loaded) throw Error("The PDF is still opening.");
			return exportPdf({
				primarySourceId: loaded.primarySourceId,
				sources: sources.current,
				pages,
				annotations: state.current.annotations,
				signal,
				onPhase: setPhase,
			});
		},
		[loaded],
	);
	const save = useCallback(
		async (copy = false) => {
			return (
				(await run("preparing-pages", async (signal) => {
					if (host.input.readOnly) throw Error("This document is read-only.");
					if (loaded?.source.viewOnlyReason)
						throw Error(loaded.source.viewOnlyReason);
					const snapshot = state.current;
					const saved = await host.save(() => bytes(signal), copy);
					if (saved && !signal.aborted && lifetime.current.alive) {
						rawDispatch({ type: "mark-saved", snapshot });
					}
					return !!saved && !signal.aborted && lifetime.current.alive;
				})) ?? false
			);
		},
		[run, loaded, bytes, file, host],
	);
	useSaveAction(save);
	const addPdfPages = useCallback(
		async (files: File[], afterPageId: string) =>
			run("adding-pages", async (signal) => {
				if (host.input.readOnly || loaded?.source.viewOnlyReason) return;
				const added: LoadedPdfSource[] = [];
				const pages: PdfPageState[] = [];
				try {
					let total = [...sources.current.values()].reduce(
						(sum, source) => sum + source.inputSize,
						0,
					);
					for (const file of files) {
						total += file.size;
						if (total > pdfRules.MAX_FILE_SIZE)
							throw Error("Combined PDF sources exceed 100 MB.");
						const result = await loadAddedPdfSource(file);
						added.push(result.source);
						pages.push(...result.pages);
						pdfRules.validatePageCount(
							state.current.pages.length + pages.length,
						);
						if (signal.aborted)
							throw new DOMException("Cancelled", "AbortError");
					}
					for (const source of added) sources.current.set(source.id, source);
					setLoaded((previous) =>
						previous
							? { ...previous, sources: new Map(sources.current) }
							: previous,
					);
					rawDispatch({ type: "add-pages", pages, afterPageId });
					return pages[0]?.id;
				} catch (error) {
					await destroyPdfSources(added);
					throw error;
				}
			}),
		[run, host, loaded],
	);
	const addBlankPage = useCallback(
		async (afterPageId: string) => {
			const page =
				state.current.pages.find((p) => p.id === afterPageId) ||
				state.current.pages[0];
			if (!page) return;
			return addPdfPages(
				[await createBlankPagePdf(getBlankPageSize(page))],
				afterPageId,
			);
		},
		[addPdfPages],
	);
	const addImagePages = useCallback(
		async (files: File[], afterPageId: string) => {
			const page =
				state.current.pages.find((p) => p.id === afterPageId) ||
				state.current.pages[0];
			if (!page) return;
			try {
				return await addPdfPages(
					[await createImagePagesPdf(files, getBlankPageSize(page))],
					afterPageId,
				);
			} catch (error) {
				await host.dialogs.error(error);
			}
		},
		[addPdfPages],
	);
	return {
		recoveryView: recoveryView.current,
		updateRecoveryView: (view: Partial<PdfRecovery["view"]>) => {
			Object.assign(recoveryView.current, view);
			host.recoveryChanged?.();
		},
		loaded:
			loaded && host.input.readOnly
				? {
						...loaded,
						source: {
							...loaded.source,
							viewOnlyReason:
								"This file is read-only. Page and annotation tools are disabled.",
						},
					}
				: loaded,
		session,
		dispatch,
		phase,
		error,
		cancel,
		save,
		addPdfPages,
		addBlankPage,
		addImagePages,
	};
}
