export default function createPdfWorker() {
	return new Worker(new URL("./pdfExport.worker.ts", import.meta.url));
}
