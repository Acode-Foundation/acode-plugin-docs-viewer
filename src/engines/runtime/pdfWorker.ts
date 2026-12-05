import * as mupdf from "mupdf";
import { pageLines, correctPdf } from "./pdfCore";
addEventListener("message", ({ data }) => {
	try {
		if (data.method === "serialize") {
			postMessage({ id: data.id, value: correctPdf(data.bytes, data.edits) });
			return;
		}
		const doc = mupdf.Document.openDocument(
			data.bytes,
			"application/pdf",
		) as mupdf.PDFDocument;
		try {
			const readOnly = doc.needsPassword() || !doc.hasPermission("edit");
			if (doc.needsPassword()) throw Error("This PDF requires a password.");
			const pages = Array.from({ length: doc.countPages() }, (_, index) => {
				const page = doc.loadPage(index);
				const pix = page.toPixmap(
					mupdf.Matrix.scale(1, 1),
					mupdf.ColorSpace.DeviceRGB,
					false,
				);
				try {
					return {
						rect: page.getBounds(),
						image: pix.asPNG(),
						lines: pageLines(page),
					};
				} finally {
					pix.destroy();
					page.destroy();
				}
			});
			postMessage({ id: data.id, value: { readOnly, pages } });
		} finally {
			doc.destroy();
		}
	} catch (error) {
		postMessage({
			id: data.id,
			error: String((error as Error).message || error),
		});
	}
});
postMessage({ type: "ready" });
