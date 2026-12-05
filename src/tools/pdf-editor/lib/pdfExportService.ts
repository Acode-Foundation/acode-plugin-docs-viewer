import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import type {
	PdfAnnotation,
	PdfExportResponse,
	PdfExportSource,
	PdfPageState,
} from "types/pdf";
import type { LoadedPdfSource } from "./pdfEngine";
import { hasPageStructureChanges } from "./pdfSessionReducer";
import createPdfWorker from "./pdfWorkerFactory";

export interface PdfExportOptions {
	primarySourceId: string;
	sources: ReadonlyMap<string, LoadedPdfSource>;
	pages: PdfPageState[];
	annotations: PdfAnnotation[];
	signal?: AbortSignal;
	onPhase: (phase: "preparing-pages" | "applying-edits" | "saving") => void;
}

let nextOperationId = 1;

export default async function exportPdf({
	primarySourceId,
	sources,
	pages,
	annotations,
	signal,
	onPhase,
}: PdfExportOptions) {
	const operationId = nextOperationId;
	nextOperationId += 1;
	onPhase("preparing-pages");
	const usedSourceIds = new Set(pages.map((page) => page.sourceId));
	const primary = sources.get(primarySourceId);
	if (!primary) throw new Error("The original PDF source is unavailable.");
	const singlePrimary =
		usedSourceIds.size === 1 && usedSourceIds.has(primarySourceId);
	const preparedBytes = singlePrimary
		? hasPageStructureChanges(pages, primary.document.numPages)
			? await extractReorderedPages(primary.document, pages)
			: copyArrayBuffer(await primary.document.getData())
		: undefined;
	const exportSources = preparedBytes
		? undefined
		: await readExportSources(
				sources,
				new Set([...usedSourceIds, primarySourceId]),
				primarySourceId,
			);
	throwIfAborted(signal);
	return runExportWorker(
		operationId,
		preparedBytes,
		exportSources,
		pages,
		annotations,
		onPhase,
		signal,
	);
}

async function extractReorderedPages(
	document: PDFDocumentProxy,
	pages: PdfPageState[],
) {
	const extracted = await document.extractPages([
		{
			document: null,
			...createExtractionOrder(pages),
		},
	]);
	return copyArrayBuffer(extracted);
}

function createExtractionOrder(pages: PdfPageState[]) {
	const orderedSources = pages
		.map((page, finalIndex) => ({ finalIndex, sourceIndex: page.sourceIndex }))
		.sort((first, second) => first.sourceIndex - second.sourceIndex);
	return {
		includePages: orderedSources.map((page) => page.sourceIndex),
		pageIndices: orderedSources.map((page) => page.finalIndex),
	};
}

function runExportWorker(
	id: number,
	preparedBytes: ArrayBuffer | undefined,
	sources: PdfExportSource[] | undefined,
	pages: PdfPageState[],
	annotations: PdfAnnotation[],
	onPhase: PdfExportOptions["onPhase"],
	signal?: AbortSignal,
) {
	return new Promise<ArrayBuffer>((resolve, reject) => {
		const worker = createPdfWorker();
		const abort = () => {
			worker.terminate();
			reject(new DOMException("PDF export cancelled.", "AbortError"));
		};
		if (signal?.aborted) {
			abort();
			return;
		}
		signal?.addEventListener("abort", abort, { once: true });
		worker.onmessage = ({ data }: MessageEvent<PdfExportResponse>) => {
			if (data.id !== id) return;
			if (data.kind === "progress") {
				onPhase(data.phase);
				return;
			}
			if (data.kind === "success") {
				finish();
				resolve(data.bytes);
			} else if (data.kind === "error") {
				finish();
				reject(new Error(data.error));
			}
		};
		worker.onerror = (event) => {
			finish();
			reject(new Error(event.message || "Unable to export this PDF."));
		};
		const transfer = preparedBytes
			? [preparedBytes]
			: (sources ?? []).map((source) => source.bytes);
		worker.postMessage(
			{ id, kind: "export", preparedBytes, sources, pages, annotations },
			transfer,
		);

		function finish() {
			signal?.removeEventListener("abort", abort);
			worker.terminate();
		}
	});
}

async function readExportSources(
	sources: ReadonlyMap<string, LoadedPdfSource>,
	usedSourceIds: Set<string>,
	primarySourceId: string,
) {
	const output: PdfExportSource[] = [];
	for (const sourceId of usedSourceIds) {
		const source = sources.get(sourceId);
		if (!source)
			throw new Error("A source document required by this PDF is unavailable.");
		output.push({
			bytes: copyArrayBuffer(await source.document.getData()),
			id: source.id,
			primary: source.id === primarySourceId,
		});
	}
	return output;
}

function copyArrayBuffer(bytes: Uint8Array) {
	return bytes.buffer.slice(
		bytes.byteOffset,
		bytes.byteOffset + bytes.byteLength,
	) as ArrayBuffer;
}

function throwIfAborted(signal?: AbortSignal) {
	if (signal?.aborted)
		throw new DOMException("PDF export cancelled.", "AbortError");
}
