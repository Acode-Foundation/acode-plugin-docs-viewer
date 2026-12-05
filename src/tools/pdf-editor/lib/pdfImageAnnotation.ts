import { decodeImage } from "lib/imageDecode";
import imageRules from "tools/image-resizer/lib/imageRules";
import type { PdfBox, PdfPageState } from "types/pdf";
import {
	getPdfPageRotation,
	getRotatedPageSize,
	toUnrotatedBox,
} from "./pdfCoordinates";

const MAX_IMAGE_EDGE = 4096;
const MAX_PLACEMENT_SIZE = 0.4;

export interface PreparedPdfImage {
	height: number;
	imageDataUrl: string;
	width: number;
}

export default async function preparePdfImageAnnotation(
	file: File,
): Promise<PreparedPdfImage> {
	imageRules.validateFile(file);
	const decoded = await decodeImage(file);
	try {
		imageRules.validateDimensions(decoded);
		const dimensions = fitPdfImageDimensions(decoded, MAX_IMAGE_EDGE);
		const canvas = window.document.createElement("canvas");
		canvas.width = dimensions.width;
		canvas.height = dimensions.height;
		try {
			const context = canvas.getContext("2d", { willReadFrequently: true });
			if (!context)
				throw new Error("Canvas processing is unavailable on this device.");
			context.drawImage(decoded.image, 0, 0, canvas.width, canvas.height);
			const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
			const transparent = hasTransparentPixels(imageData.data);
			const imageDataUrl = transparent
				? canvas.toDataURL("image/png")
				: canvas.toDataURL("image/jpeg", imageRules.LOSSY_QUALITY);
			return { ...dimensions, imageDataUrl };
		} finally {
			canvas.width = 0;
			canvas.height = 0;
		}
	} finally {
		decoded.close();
	}
}

export function fitPdfImageDimensions(
	dimensions: Pick<PreparedPdfImage, "height" | "width">,
	maximumEdge = MAX_IMAGE_EDGE,
) {
	const scale = Math.min(
		1,
		maximumEdge / Math.max(dimensions.width, dimensions.height),
	);
	return {
		height: Math.max(1, Math.round(dimensions.height * scale)),
		width: Math.max(1, Math.round(dimensions.width * scale)),
	};
}

export function hasTransparentPixels(pixels: Uint8ClampedArray) {
	for (let index = 3; index < pixels.length; index += 4) {
		if (pixels[index] < 255) return true;
	}
	return false;
}

export function createPdfImagePlacement(
	page: PdfPageState,
	dimensions: Pick<PreparedPdfImage, "height" | "width">,
): PdfBox {
	const rotation = getPdfPageRotation(page);
	const pageSize = getRotatedPageSize(page, rotation);
	const imageRatio = dimensions.width / dimensions.height;
	const placementRatio = imageRatio * (pageSize.height / pageSize.width);
	const width = Math.min(
		MAX_PLACEMENT_SIZE,
		MAX_PLACEMENT_SIZE * placementRatio,
	);
	const height = width / placementRatio;
	return toUnrotatedBox(
		{
			height,
			width,
			x: (1 - width) / 2,
			y: (1 - height) / 2,
		},
		rotation,
	);
}
