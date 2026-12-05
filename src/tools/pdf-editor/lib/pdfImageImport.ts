import { createDocumentFile } from "lib/documentFile";
import { decodeImage, encodeCanvas } from "lib/imageDecode";
import { PDFDocument } from "pdf-lib";
import imageRules from "tools/image-resizer/lib/imageRules";

interface PdfImagePageSize {
	height: number;
	width: number;
}

export default async function createImagePagesPdf(
	files: File[],
	pageSize: PdfImagePageSize,
	onProgress?: (progress: number) => void,
) {
	for (const file of files) imageRules.validateFile(file);
	const document = await PDFDocument.create();
	for (const [index, file] of files.entries()) {
		const decoded = await decodeImage(file);
		try {
			imageRules.validateDimensions({
				height: decoded.height,
				width: decoded.width,
			});
			const canvas = documentCanvas(decoded.width, decoded.height);
			const context = canvas.getContext("2d", { alpha: false });
			if (!context)
				throw new Error("Canvas processing is unavailable on this device.");
			context.fillStyle = "#ffffff";
			context.fillRect(0, 0, canvas.width, canvas.height);
			context.drawImage(decoded.image, 0, 0, canvas.width, canvas.height);
			const blob = await encodeCanvas(canvas, "image/jpeg", 0.92);
			const image = await document.embedJpg(await blob.arrayBuffer());
			const page = document.addPage([pageSize.width, pageSize.height]);
			const fitted = image.scaleToFit(pageSize.width, pageSize.height);
			page.drawImage(image, {
				height: fitted.height,
				width: fitted.width,
				x: (pageSize.width - fitted.width) / 2,
				y: (pageSize.height - fitted.height) / 2,
			});
			canvas.width = 0;
			canvas.height = 0;
		} finally {
			decoded.close();
		}
		onProgress?.((index + 1) / files.length);
	}
	const bytes = await document.save({ addDefaultPage: false });
	return createDocumentFile([copyArrayBuffer(bytes)], "Imported images.pdf", {
		type: "application/pdf",
	});
}

function documentCanvas(width: number, height: number) {
	const canvas = window.document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	return canvas;
}

function copyArrayBuffer(bytes: Uint8Array) {
	return bytes.buffer.slice(
		bytes.byteOffset,
		bytes.byteOffset + bytes.byteLength,
	) as ArrayBuffer;
}
