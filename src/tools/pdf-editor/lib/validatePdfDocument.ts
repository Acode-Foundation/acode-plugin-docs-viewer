import type { PdfExportResponse } from "types/pdf";
import createPdfWorker from "./pdfWorkerFactory";

export default async function validatePdfDocument(file: File) {
	const bytes = await file.arrayBuffer();
	return new Promise<void>((resolve, reject) => {
		const worker = createPdfWorker();
		worker.onmessage = ({ data }: MessageEvent<PdfExportResponse>) => {
			if (data.kind === "valid") {
				worker.terminate();
				resolve();
			} else if (data.kind === "error") {
				worker.terminate();
				reject(new Error(data.error));
			}
		};
		worker.onerror = (event) => {
			worker.terminate();
			reject(new Error(event.message || "Unable to validate this PDF."));
		};
		worker.postMessage({ id: 1, kind: "validate", bytes }, [bytes]);
	});
}
