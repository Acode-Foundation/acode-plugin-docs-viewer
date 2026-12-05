import * as mupdf from "mupdf";

export interface PdfLine {
	text: string;
	rect: mupdf.Rect;
	origin: mupdf.Point;
	font: string;
	size: number;
	color: mupdf.Color;
	editable: boolean;
}
const standardFonts = new Set([
	"Helvetica",
	"Helvetica-Bold",
	"Helvetica-Oblique",
	"Helvetica-BoldOblique",
	"Times-Roman",
	"Times-Bold",
	"Times-Italic",
	"Times-BoldItalic",
	"Courier",
	"Courier-Bold",
	"Courier-Oblique",
	"Courier-BoldOblique",
]);

/** The feasibility gate admits only horizontal, uniform, base-14 text on plain pages. */
export function pageLines(page: mupdf.PDFPage): PdfLine[] {
	const result: PdfLine[] = [];
	let current: PdfLine | undefined;
	const transform = page.getTransform();
	let hasObjects =
		transform[1] !== 0 ||
		transform[2] !== 0 ||
		page
			.getAnnotations()
			.some((annotation) => annotation.getType() === "Redact");
	const objects = new mupdf.Device({
		fillPath() {
			hasObjects = true;
		},
		strokePath() {
			hasObjects = true;
		},
		fillImage() {
			hasObjects = true;
		},
		fillShade() {
			hasObjects = true;
		},
		clipText() {
			hasObjects = true;
		},
		strokeText() {
			hasObjects = true;
		},
	});
	page.runPageContents(objects, mupdf.Matrix.identity);
	objects.close();
	objects.destroy();
	const text = page.toStructuredText("preserve-whitespace");
	text.walk({
		beginLine(rect, wmode, direction) {
			current = {
				text: "",
				rect,
				origin: [0, 0],
				font: "",
				size: 0,
				color: [0, 0, 0],
				editable:
					!hasObjects && !wmode && direction[0] === 1 && direction[1] === 0,
			};
		},
		onChar(char, origin, font, size, _quad, color) {
			if (!current) return;
			if (!current.text)
				Object.assign(current, { origin, font: font.getName(), size, color });
			else if (
				current.font !== font.getName() ||
				current.size !== size ||
				current.origin[1] !== origin[1] ||
				String(current.color) !== String(color)
			)
				current.editable = false;
			current.text += char;
		},
		endLine() {
			if (current) {
				current.editable &&=
					standardFonts.has(current.font) &&
					/^[\x20-\x7e]+$/.test(current.text);
				result.push(current);
			}
		},
	});
	text.destroy();
	return result;
}

export function correctPdf(
	bytes: ArrayBuffer,
	edits: Record<number, Record<number, string>>,
) {
	const document = mupdf.Document.openDocument(
		bytes,
		"application/pdf",
	) as mupdf.PDFDocument;
	try {
		if (
			document.needsPassword() ||
			!document.hasPermission("edit") ||
			!document.getTrailer().get("Root", "StructTreeRoot").isNull()
		)
			throw Error("This PDF does not support safe text corrections.");
		for (const [pageIndex, changes] of Object.entries(edits)) {
			const page = document.loadPage(+pageIndex);
			try {
				const lines = pageLines(page);
				for (const [lineIndex, replacement] of Object.entries(changes)) {
					const line = lines[+lineIndex];
					if (!line?.editable || !/^[\x20-\x7e]*$/.test(replacement))
						throw Error("This text cannot be safely corrected yet.");
					if (replacement === line.text) continue;
					const font = new mupdf.Font(line.font);
					try {
						const width = [...replacement].reduce(
							(sum, char) =>
								sum + font.advanceGlyph(font.encodeCharacter(char)) * line.size,
							0,
						);
						if (width > line.rect[2] - line.origin[0] + 0.1)
							throw Error(
								"The replacement must fit inside the original text bounds.",
							);
						const annotationCount = page.getObject().get("Annots").length;
						const redaction = page.createAnnotation("Redact");
						redaction.setRect(line.rect);
						page.applyRedactions(
							false,
							mupdf.PDFPage.REDACT_IMAGE_NONE,
							mupdf.PDFPage.REDACT_LINE_ART_NONE,
							mupdf.PDFPage.REDACT_TEXT_REMOVE,
						);
						if (page.getObject().get("Annots").length !== annotationCount)
							throw Error(
								"This correction would change an existing annotation.",
							);
						const object = page.getObject();
						const resources = object.getInheritable("Resources");
						const fonts = resources.get("Font");
						let name = "DocsCorrection";
						while (!fonts.get(name).isNull()) name += "X";
						fonts.put(name, document.addSimpleFont(font));
						const origin = mupdf.Matrix.invert(page.getTransform());
						const point = [
							line.origin[0] * origin[0] +
								line.origin[1] * origin[2] +
								origin[4],
							line.origin[0] * origin[1] +
								line.origin[1] * origin[3] +
								origin[5],
						];
						const escaped = replacement.replace(/[\\()]/g, "\\$&");
						const color =
							line.color.length === 1
								? `${line.color[0]} g`
								: line.color.length === 3
									? `${line.color.join(" ")} rg`
									: `${line.color.join(" ")} k`;
						const stream = document.addStream(
							`q BT /${name} ${line.size} Tf ${color} 1 0 0 1 ${point[0]} ${point[1]} Tm (${escaped}) Tj ET Q`,
							{},
						);
						const old = object.get("Contents");
						const contents = document.newArray();
						if (old.isArray()) old.forEach((value) => contents.push(value));
						else if (!old.isNull()) contents.push(old);
						contents.push(stream);
						object.put("Contents", contents);
					} finally {
						font.destroy();
					}
				}
			} finally {
				page.destroy();
			}
		}
		const output = document.saveToBuffer({ garbage: 3, compress: true });
		try {
			return new Uint8Array(output.asUint8Array()).buffer;
		} finally {
			output.destroy();
		}
	} finally {
		document.destroy();
	}
}
