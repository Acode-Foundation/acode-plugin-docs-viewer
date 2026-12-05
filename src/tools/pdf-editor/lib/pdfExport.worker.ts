import unicodeFontUrl from "@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?inline";
import type { PdfExportResponse, PdfWorkerRequest } from "types/pdf";
import { buildEditedPdf, validatePdfBytes } from "./pdfExportCore";

self.addEventListener(
	"message",
	async ({ data }: MessageEvent<PdfWorkerRequest>) => {
		try {
			if (data.kind === "validate") {
				await validatePdfBytes(data.bytes);
				postResponse({ id: data.id, kind: "valid" });
				return;
			}
			const fontBytes = await fetch(unicodeFontUrl).then((response) =>
				response.arrayBuffer(),
			);
			const bytes = await buildEditedPdf(
				{
					preparedBytes: data.preparedBytes,
					sources: data.sources,
				},
				data.pages,
				data.annotations,
				fontBytes,
				(phase) => postResponse({ id: data.id, kind: "progress", phase }),
			);
			const output = bytes.buffer.slice(
				bytes.byteOffset,
				bytes.byteOffset + bytes.byteLength,
			) as ArrayBuffer;
			postResponse({ id: data.id, kind: "success", bytes: output }, [output]);
		} catch (error) {
			postResponse({
				id: data.id,
				kind: "error",
				error: error instanceof Error ? error.message : String(error),
			});
		}
	},
);

function postResponse(
	response: PdfExportResponse,
	transfer: Transferable[] = [],
) {
	self.postMessage(response, { transfer });
}
