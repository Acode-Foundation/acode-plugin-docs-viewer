import type { PdfBox, PdfPoint } from "types/pdf";

export const PDF_TEXT_INITIAL_MAX_WIDTH = 0.35;
export const PDF_TEXT_LINE_HEIGHT = 1.25;
export const PDF_TEXT_MAX_FONT_SIZE = 144;
export const PDF_TEXT_MIN_FONT_SIZE = 6;

export interface PdfTextLayout {
	box: PdfBox;
	lines: string[];
}

interface FitPdfTextOptions {
	fontSize: number;
	pageHeight: number;
	pageWidth: number;
	position: PdfPoint;
	text: string;
	maxWidth?: number;
	measureText?: (text: string) => number;
}

interface PdfTextScale {
	box: PdfBox;
	factor: number;
	fontSize: number;
}

let measurementContext: CanvasRenderingContext2D | null | undefined;

export default function fitPdfText({
	fontSize,
	pageHeight,
	pageWidth,
	position,
	text,
	maxWidth = PDF_TEXT_INITIAL_MAX_WIDTH,
	measureText,
}: FitPdfTextOptions): PdfTextLayout {
	const safePageWidth = Math.max(1, pageWidth);
	const safePageHeight = Math.max(1, pageHeight);
	const maximumWidth = Math.max(
		1,
		Math.min(maxWidth, 1 - PAGE_MARGIN * 2) * safePageWidth,
	);
	const measure =
		measureText ?? ((value: string) => measureBrowserText(value, fontSize));
	const lines = wrapPdfText(
		text,
		Math.max(1, maximumWidth - TEXT_WIDTH_GUARD),
		measure,
	);
	const measuredWidth = Math.max(
		fontSize * 0.5,
		...lines.map((line) => measure(line)),
	);
	const width = Math.min(maximumWidth, measuredWidth + TEXT_WIDTH_GUARD);
	const height = Math.min(
		safePageHeight * (1 - PAGE_MARGIN * 2),
		lines.length * fontSize * PDF_TEXT_LINE_HEIGHT,
	);
	const normalizedWidth = width / safePageWidth;
	const normalizedHeight = height / safePageHeight;
	return {
		box: {
			x: clamp(position.x, PAGE_MARGIN, 1 - PAGE_MARGIN - normalizedWidth),
			y: clamp(position.y, PAGE_MARGIN, 1 - PAGE_MARGIN - normalizedHeight),
			width: normalizedWidth,
			height: normalizedHeight,
		},
		lines,
	};
}

export function scalePdfTextBox(
	box: PdfBox,
	fontSize: number,
	targetFontSize: number,
): PdfTextScale {
	const safeFontSize = Math.max(PDF_TEXT_MIN_FONT_SIZE, fontSize);
	const boundaryFactor = Math.min(
		box.width > 0 ? (1 - box.x) / box.width : 1,
		box.height > 0 ? (1 - box.y) / box.height : 1,
	);
	const minimumFactor = PDF_TEXT_MIN_FONT_SIZE / safeFontSize;
	const maximumFactor = Math.max(
		minimumFactor,
		Math.min(PDF_TEXT_MAX_FONT_SIZE / safeFontSize, boundaryFactor),
	);
	const factor = clamp(
		targetFontSize / safeFontSize,
		minimumFactor,
		maximumFactor,
	);
	return {
		box: {
			...box,
			width: box.width * factor,
			height: box.height * factor,
		},
		factor,
		fontSize: safeFontSize * factor,
	};
}

export function wrapPdfText(
	text: string,
	maxWidth: number,
	measureText: (text: string) => number,
) {
	const lines: string[] = [];
	for (const paragraph of text.split("\n")) {
		const words = paragraph.trim().split(/\s+/).filter(Boolean);
		if (!words.length) {
			lines.push("");
			continue;
		}
		let line = "";
		for (const word of words) {
			for (const segment of splitLongWord(word, maxWidth, measureText)) {
				const candidate = line ? `${line} ${segment}` : segment;
				if (line && measureText(candidate) > maxWidth) {
					lines.push(line);
					line = segment;
				} else {
					line = candidate;
				}
			}
		}
		lines.push(line);
	}
	return lines.length ? lines : [""];
}

function measureBrowserText(text: string, fontSize: number) {
	const context = getMeasurementContext();
	if (!context) return estimateTextWidth(text, fontSize);
	context.font = `400 ${fontSize}px Manrope`;
	return context.measureText(text).width;
}

function getMeasurementContext() {
	if (measurementContext !== undefined) return measurementContext;
	if (typeof document === "undefined") return null;
	measurementContext = document.createElement("canvas").getContext("2d");
	return measurementContext;
}

function estimateTextWidth(text: string, fontSize: number) {
	return Array.from(text).reduce((width, character) => {
		if (/\s/.test(character)) return width + fontSize * 0.32;
		if (/[A-ZMW@#%]/.test(character)) return width + fontSize * 0.72;
		if (/[ilI1.,'`]/.test(character)) return width + fontSize * 0.3;
		return width + fontSize * 0.55;
	}, 0);
}

function splitLongWord(
	word: string,
	maxWidth: number,
	measureText: (text: string) => number,
) {
	if (measureText(word) <= maxWidth) return [word];
	const segments: string[] = [];
	let segment = "";
	for (const character of Array.from(word)) {
		const candidate = `${segment}${character}`;
		if (segment && measureText(candidate) > maxWidth) {
			segments.push(segment);
			segment = character;
		} else {
			segment = candidate;
		}
	}
	if (segment) segments.push(segment);
	return segments;
}

function clamp(value: number, minimum: number, maximum: number) {
	return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

const PAGE_MARGIN = 0.01;
const TEXT_WIDTH_GUARD = 1;
