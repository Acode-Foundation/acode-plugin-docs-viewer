import type {
	OnProgressParameters,
	PDFDocumentLoadingTask,
	PDFDocumentProxy,
} from "pdfjs-dist/types/src/display/api";
import type { PdfDocumentOrigin, PdfPageState, PdfSource } from "types/pdf";
import getPdfAssetPaths, { pdfWorkerUrl } from "./pdfAssetPaths";
import pdfRules from "./pdfRules";
import validatePdfDocument from "./validatePdfDocument";

export interface LoadedPdfDocument {
	origin: PdfDocumentOrigin;
	pages: PdfPageState[];
	primarySourceId: string;
	source: PdfSource;
	sources: Map<string, LoadedPdfSource>;
}

export interface LoadedPdfSource {
	document: PDFDocumentProxy;
	file: File;
	id: string;
	inputSize: number;
	loadingTask: PDFDocumentLoadingTask;
	name: string;
	pageCount: number;
	size: number;
}

export default async function loadPdfDocument(
	file: File,
	onProgress?: (progress: number) => void,
): Promise<LoadedPdfDocument> {
	const source = await loadPdfSource(
		file,
		"source-primary",
		file.size,
		onProgress,
	);
	const viewOnlyReason = await getDocumentViewOnlyReason(source.document);
	const pages = await loadPageStates(source.document, source.id, true);
	return {
		origin: { kind: "opened" },
		pages,
		primarySourceId: source.id,
		source: {
			file,
			name: file.name,
			size: file.size,
			pageCount: source.document.numPages,
			fingerprint: source.document.fingerprints[0] ?? file.name,
			viewOnlyReason,
		},
		sources: new Map([[source.id, source]]),
	};
}

export async function loadAddedPdfSource(
	file: File,
	inputSize = file.size,
	onProgress?: (progress: number) => void,
) {
	const source = await loadPdfSource(
		file,
		createPdfSourceId(),
		inputSize,
		onProgress,
	);
	try {
		const viewOnlyReason = await getDocumentViewOnlyReason(source.document);
		if (viewOnlyReason)
			throw new Error(
				"Signed, XFA, or JavaScript-driven PDFs cannot be added because their interactive structures may be lost.",
			);
		return {
			pages: await loadPageStates(source.document, source.id, false),
			source,
		};
	} catch (error) {
		await source.loadingTask.destroy();
		throw error;
	}
}

export async function destroyPdfSources(sources: Iterable<LoadedPdfSource>) {
	await Promise.all(
		Array.from(sources, (source) =>
			source.loadingTask.destroy().catch(console.error),
		),
	);
}

async function loadPdfSource(
	file: File,
	id: string,
	inputSize: number,
	onProgress?: (progress: number) => void,
): Promise<LoadedPdfSource> {
	await pdfRules.validateFile(file);
	const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
	pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl();
	const loadingTask = pdfjs.getDocument({
		data: new Uint8Array(await file.arrayBuffer()),
		cMapPacked: true,
		enableXfa: false,
		...getPdfAssetPaths(),
	});
	loadingTask.onPassword = (
		updatePassword: (password: string | Error) => void,
	) =>
		updatePassword(new Error("Password-protected PDFs are not supported yet."));
	loadingTask.onProgress = ({ loaded, total }: OnProgressParameters) => {
		if (total && onProgress) onProgress(Math.min(1, loaded / total));
	};

	try {
		const document = await loadingTask.promise;
		pdfRules.validatePageCount(document.numPages);
		await validatePdfDocument(file);
		return {
			document,
			file,
			id,
			inputSize,
			loadingTask,
			name: file.name,
			pageCount: document.numPages,
			size: file.size,
		};
	} catch (error) {
		await loadingTask.destroy();
		throw normalizeLoadError(error);
	}
}

async function loadPageStates(
	document: PDFDocumentProxy,
	sourceId: string,
	primary: boolean,
) {
	const pages: PdfPageState[] = [];
	for (let start = 1; start <= document.numPages; start += 12) {
		const end = Math.min(document.numPages, start + 11);
		const batch = await Promise.all(
			Array.from({ length: end - start + 1 }, async (_, offset) => {
				const sourceIndex = start + offset - 1;
				const page = await document.getPage(sourceIndex + 1);
				const viewport = page.getViewport({ scale: 1, rotation: 0 });
				return {
					id: primary ? `page-${sourceIndex + 1}` : createPdfPageId(),
					sourceId,
					sourceIndex,
					sourceRotation: page.rotate as PdfPageState["rotation"],
					rotation: 0 as const,
					width: viewport.width,
					height: viewport.height,
				};
			}),
		);
		pages.push(...batch);
	}
	return pages;
}

async function getDocumentViewOnlyReason(document: PDFDocumentProxy) {
	const [signatures, hasJavaScript] = await Promise.all([
		document.getSignatures(),
		document.hasJSActions(),
	]);
	return getViewOnlyReason(
		document.isPureXfa,
		Boolean(signatures?.length),
		hasJavaScript,
	);
}

function getViewOnlyReason(
	isPureXfa: boolean,
	hasSignatures: boolean,
	hasJavaScript: boolean,
) {
	if (hasSignatures)
		return "This PDF is digitally signed. It is open read-only so its signatures remain intact.";
	if (isPureXfa)
		return "This interactive XFA PDF is open read-only because its form structure cannot be safely edited.";
	if (hasJavaScript)
		return "This interactive PDF contains document scripts and is open read-only for safety.";
	return undefined;
}

function normalizeLoadError(error: unknown) {
	const message = error instanceof Error ? error.message : String(error);
	if (/password|encrypted/i.test(message))
		return new Error("Password-protected PDFs are not supported yet.");
	if (/invalid pdf/i.test(message))
		return new Error("This PDF is damaged or invalid and could not be opened.");
	return error instanceof Error ? error : new Error(message);
}

function createPdfSourceId() {
	return `source-${createUniqueId()}`;
}

function createPdfPageId() {
	return `page-${createUniqueId()}`;
}

function createUniqueId() {
	if (typeof crypto !== "undefined" && "randomUUID" in crypto)
		return crypto.randomUUID();
	return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
