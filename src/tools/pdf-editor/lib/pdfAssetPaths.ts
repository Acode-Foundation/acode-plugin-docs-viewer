let baseUrl = "";
export function configurePdfAssets(base: string) {
	baseUrl = base;
}
export function pdfWorkerUrl() {
	return baseUrl + "pdf.worker.mjs";
}
export default function getPdfAssetPaths() {
	return {
		cMapUrl: baseUrl + "pdf-assets/cmaps/",
		standardFontDataUrl: baseUrl + "pdf-assets/standard_fonts/",
		wasmUrl: baseUrl + "pdf-assets/wasm/",
	};
}
