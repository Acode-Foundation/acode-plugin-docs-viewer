import { createDocumentFile } from "lib/documentFile";
import { PDFDocument } from "pdf-lib";
import type { PdfPageState } from "types/pdf";

export interface PdfBlankPageSize {
	height: number;
	width: number;
}

export type PdfBlankPageFormat = "a4" | "letter";
export type PdfBlankPageOrientation = "landscape" | "portrait";

export default async function createBlankPagePdf(
	size: PdfBlankPageSize,
	name = "blank-page.pdf",
) {
	const document = await PDFDocument.create();
	document.addPage([size.width, size.height]);
	const bytes = await document.save({ addDefaultPage: false });
	return createDocumentFile([copyArrayBuffer(bytes)], name, {
		type: "application/pdf",
	});
}

export function getBlankPageSize(page: PdfPageState): PdfBlankPageSize {
	const rotation = ((page.sourceRotation ?? 0) + page.rotation) % 180;
	return rotation
		? { height: page.width, width: page.height }
		: { height: page.height, width: page.width };
}

export function getNewPdfPageSize(
	format: PdfBlankPageFormat,
	orientation: PdfBlankPageOrientation,
): PdfBlankPageSize {
	const portrait =
		format === "letter"
			? { height: 792, width: 612 }
			: { height: 841.89, width: 595.28 };
	return orientation === "portrait"
		? portrait
		: { height: portrait.width, width: portrait.height };
}

function copyArrayBuffer(bytes: Uint8Array) {
	return bytes.buffer.slice(
		bytes.byteOffset,
		bytes.byteOffset + bytes.byteLength,
	) as ArrayBuffer;
}
