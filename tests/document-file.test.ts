import { createDocumentFile } from "../src/lib/documentFile";
import { readDocument } from "../src/host/io";
import createBlankPagePdf from "../src/tools/pdf-editor/lib/pdfBlankPage";
import { PDFDocument } from "pdf-lib";
import type { Acode } from "../src/host/types";

it("loads binary documents and creates PDF pages when Cordova replaces File", async () => {
	const browserFile = globalThis.File;
	// Cordova's File constructor accepts a path and has no Blob methods.
	globalThis.File = class CordovaFile {} as unknown as typeof File;
	try {
		const bytes = new Uint8Array([0, 255, 80, 68, 70]).buffer;
		const acode = {
			require: () => () => ({
				stat: async () => ({ size: bytes.byteLength }),
				readFile: async () => bytes,
			}),
		} as unknown as Acode;
		const file = await readDocument(acode, {
			name: "sample.pdf",
			uri: "file:///sample.pdf",
		});
		expect(file.name).toBe("sample.pdf");
		expect(await file.arrayBuffer()).toEqual(bytes);
		expect(await file.slice(1, 3).arrayBuffer()).toEqual(bytes.slice(1, 3));
		const blank = await createBlankPagePdf({ width: 595, height: 842 });
		expect(blank.type).toBe("application/pdf");
		expect(
			(await PDFDocument.load(await blank.arrayBuffer())).getPageCount(),
		).toBe(1);
		const image = createDocumentFile([bytes], "image.png", {
			type: "image/png",
		});
		expect(image).toBeInstanceOf(Blob);
		expect(image.size).toBe(bytes.byteLength);
	} finally {
		globalThis.File = browserFile;
	}
});
