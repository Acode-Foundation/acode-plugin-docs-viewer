import fontkit from "@pdf-lib/fontkit";
import { hexToRgb } from "lib/color";
import {
	degrees,
	LineCapStyle,
	PDFDocument,
	type PDFFont,
	type PDFPage,
	rgb,
} from "pdf-lib";
import type { PdfAnnotation, PdfExportSource, PdfPageState } from "types/pdf";
import {
	getRotatedPageSize,
	toPdfBox,
	toRotatedBox,
	toUnrotatedPoint,
} from "./pdfCoordinates";
import { PDF_TEXT_LINE_HEIGHT, wrapPdfText } from "./pdfTextLayout";

export async function validatePdfBytes(bytes: ArrayBuffer) {
	try {
		const document = await PDFDocument.load(bytes, { updateMetadata: false });
		if (document.isEncrypted)
			throw new Error("Encrypted PDFs cannot be edited in Docs Workspace.");
	} catch (error) {
		throw normalizePdfLibError(error);
	}
}

export async function buildEditedPdf(
	input: { preparedBytes?: ArrayBuffer; sources?: PdfExportSource[] },
	pages: PdfPageState[],
	annotations: PdfAnnotation[],
	fontBytes: ArrayBuffer | Uint8Array,
	onPhase: (phase: "applying-edits" | "saving") => void,
) {
	let document: PDFDocument;
	try {
		document = input.preparedBytes
			? await PDFDocument.load(input.preparedBytes, { updateMetadata: false })
			: await composePdfSources(input.sources ?? [], pages);
	} catch (error) {
		throw normalizePdfLibError(error);
	}
	if (document.isEncrypted)
		throw new Error("Encrypted PDFs cannot be edited in Docs Workspace.");
	if (document.getPageCount() !== pages.length)
		throw new Error("The prepared PDF does not match the current page order.");

	document.registerFontkit(fontkit);
	const font = await document.embedFont(fontBytes, { subset: true });
	const characters = new Set(font.getCharacterSet());
	for (const annotation of annotations) {
		if (annotation.kind !== "text") continue;
		const missing = [...annotation.text].find(
			(character) =>
				!/[\r\n\t]/.test(character) &&
				!characters.has(character.codePointAt(0)!),
		);
		if (missing)
			throw new Error(
				`The bundled PDF text font does not support “${missing}”. Change this text or insert it as an image before saving.`,
			);
	}
	onPhase("applying-edits");
	const outputPages = document.getPages();
	for (const [index, pageState] of pages.entries()) {
		const page = outputPages[index];
		applyPageRotation(page, pageState.rotation);
		for (const annotation of annotations) {
			if (annotation.pageId === pageState.id)
				await drawAnnotation(document, page, annotation, font);
		}
	}
	onPhase("saving");
	return document.save({
		addDefaultPage: false,
		updateFieldAppearances: false,
	});
}

async function composePdfSources(
	sources: PdfExportSource[],
	pages: PdfPageState[],
) {
	if (!sources.length)
		throw new Error("No PDF sources are available to export.");
	const loadedSources = new Map<string, PDFDocument>();
	for (const source of sources) {
		const document = await PDFDocument.load(source.bytes, {
			updateMetadata: false,
		});
		if (document.isEncrypted)
			throw new Error("Encrypted PDFs cannot be edited in Docs Workspace.");
		loadedSources.set(source.id, document);
	}
	const output = await PDFDocument.create();
	const primary = sources.find((source) => source.primary);
	if (primary) copyMetadata(loadedSources.get(primary.id), output);
	for (const page of pages) {
		const source = loadedSources.get(page.sourceId);
		if (!source)
			throw new Error(
				"A source document required by this page is unavailable.",
			);
		if (page.sourceIndex >= source.getPageCount())
			throw new Error(
				"A source page required by this document is unavailable.",
			);
		const [copiedPage] = await output.copyPages(source, [page.sourceIndex]);
		output.addPage(copiedPage);
	}
	return output;
}

async function drawAnnotation(
	document: PDFDocument,
	page: PDFPage,
	annotation: PdfAnnotation,
	font: PDFFont,
) {
	const { width, height } = page.getSize();
	switch (annotation.kind) {
		case "highlight": {
			const color = parseColor(annotation.color);
			for (const rect of annotation.rects) {
				page.drawRectangle({
					...toPdfBox(rect, width, height),
					color,
					opacity: annotation.opacity,
				});
			}
			return;
		}
		case "ink": {
			const color = parseColor(annotation.color);
			const thickness = annotation.width * annotation.strokeScale;
			for (const stroke of annotation.strokes) {
				for (let index = 1; index < stroke.length; index += 1) {
					const start = stroke[index - 1];
					const end = stroke[index];
					page.drawLine({
						start: { x: start.x * width, y: height - start.y * height },
						end: { x: end.x * width, y: height - end.y * height },
						color,
						lineCap: LineCapStyle.Round,
						thickness,
					});
				}
			}
			return;
		}
		case "text": {
			const color = parseColor(annotation.color);
			const rotation = normalizeRotation(page.getRotation().angle);
			const box = toRotatedBox(annotation, rotation);
			const pageSize = getRotatedPageSize({ width, height }, rotation);
			const lines = wrapPdfText(
				annotation.text,
				box.width * pageSize.width,
				(value) => font.widthOfTextAtSize(value, annotation.fontSize),
			);
			const baseline = toUnrotatedPoint(
				{
					x: box.x,
					y: box.y + annotation.fontSize / pageSize.height,
				},
				rotation,
			);
			page.drawText(lines.join("\n"), {
				color,
				font,
				lineHeight: annotation.fontSize * PDF_TEXT_LINE_HEIGHT,
				maxWidth: box.width * pageSize.width,
				rotate: degrees(rotation),
				size: annotation.fontSize,
				x: baseline.x * width,
				y: height - baseline.y * height,
			});
			return;
		}
		case "signature":
		case "image": {
			const image = annotation.imageDataUrl.startsWith("data:image/jpeg")
				? await document.embedJpg(annotation.imageDataUrl)
				: await document.embedPng(annotation.imageDataUrl);
			page.drawImage(image, toPdfBox(annotation, width, height));
		}
	}
}

function applyPageRotation(page: PDFPage, rotation: PdfPageState["rotation"]) {
	if (!rotation) return;
	page.setRotation(degrees((page.getRotation().angle + rotation) % 360));
}

function parseColor(value: string) {
	const channels = hexToRgb(value);
	const red = channels.red / 255;
	const green = channels.green / 255;
	const blue = channels.blue / 255;
	return rgb(red, green, blue);
}

function normalizeRotation(rotation: number) {
	return (((rotation % 360) + 360) % 360) as PdfPageState["rotation"];
}

function normalizePdfLibError(error: unknown) {
	const message = error instanceof Error ? error.message : String(error);
	if (/encrypt|password/i.test(message))
		return new Error("Encrypted PDFs cannot be edited in Docs Workspace.");
	return error instanceof Error ? error : new Error(message);
}

function copyMetadata(source: PDFDocument | undefined, output: PDFDocument) {
	if (!source) return;
	const title = source.getTitle();
	const author = source.getAuthor();
	const subject = source.getSubject();
	const keywords = source.getKeywords();
	const creator = source.getCreator();
	const producer = source.getProducer();
	const creationDate = source.getCreationDate();
	const modificationDate = source.getModificationDate();
	if (title) output.setTitle(title);
	if (author) output.setAuthor(author);
	if (subject) output.setSubject(subject);
	if (keywords) output.setKeywords(keywords.split(/[,;]\s*/).filter(Boolean));
	if (creator) output.setCreator(creator);
	if (producer) output.setProducer(producer);
	if (creationDate) output.setCreationDate(creationDate);
	if (modificationDate) output.setModificationDate(modificationDate);
}
