import formatBytes from "lib/formatBytes";
import type { ImageDimensions, SupportedImageMimeType } from "types/image";

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const MAX_PIXEL_COUNT = 60_000_000;
const LOSSY_QUALITY = 0.92;
const MIME_BY_EXTENSION: Record<string, SupportedImageMimeType> = {
	heic: "image/heic",
	heif: "image/heif",
	jpeg: "image/jpeg",
	jpg: "image/jpeg",
	png: "image/png",
	webp: "image/webp",
};
const SUPPORTED_TYPES = new Set(Object.values(MIME_BY_EXTENSION));

const imageRules = {
	MAX_FILE_SIZE,
	MAX_PIXEL_COUNT,
	LOSSY_QUALITY,
	calculatePreset,
	calculateLinkedDimensions,
	createOutputName,
	formatBytes,
	getOutputMimeType,
	normalizeMimeType,
	validateDimensions,
	validateFile,
};

export default imageRules;

function calculatePreset(source: ImageDimensions, scale: number) {
	return {
		width: Math.max(1, Math.round(source.width * scale)),
		height: Math.max(1, Math.round(source.height * scale)),
	};
}

function calculateLinkedDimensions(
	source: ImageDimensions,
	changedSide: "width" | "height",
	value: number,
) {
	const normalizedValue = Number.isFinite(value)
		? Math.max(1, Math.round(value))
		: 1;
	if (changedSide === "width") {
		const width = Math.min(source.width, normalizedValue);
		return {
			width,
			height: Math.max(
				1,
				Math.min(
					source.height,
					Math.round((width * source.height) / source.width),
				),
			),
		};
	}

	const height = Math.min(source.height, normalizedValue);
	return {
		width: Math.max(
			1,
			Math.min(
				source.width,
				Math.round((height * source.width) / source.height),
			),
		),
		height,
	};
}

function createOutputName(
	name: string,
	dimensions: ImageDimensions,
	mimeType: string,
) {
	const baseName =
		name
			.replace(/\.[^.]+$/, "")
			.replace(/[^a-zA-Z0-9 -]/g, "")
			.trim() || "image";
	const extension =
		mimeType === "image/png"
			? "png"
			: mimeType === "image/webp"
				? "webp"
				: "jpg";
	return `${baseName}-${dimensions.width}x${dimensions.height}.${extension}`;
}

function getOutputMimeType(mimeType: SupportedImageMimeType) {
	return mimeType === "image/heic" || mimeType === "image/heif"
		? "image/jpeg"
		: mimeType;
}

function normalizeMimeType(file: File) {
	const declaredType = file.type.toLowerCase() as SupportedImageMimeType;
	if (SUPPORTED_TYPES.has(declaredType)) return declaredType;
	const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
	return MIME_BY_EXTENSION[extension] ?? null;
}

function validateDimensions(dimensions: ImageDimensions) {
	if (dimensions.width < 1 || dimensions.height < 1) {
		throw new Error("This image has invalid dimensions.");
	}
	if (dimensions.width * dimensions.height > MAX_PIXEL_COUNT) {
		throw new Error(
			"This image is over 60 megapixels. Choose a smaller image.",
		);
	}
}

function validateFile(file: File) {
	if (file.size > MAX_FILE_SIZE) {
		throw new Error("This image is over 50 MB. Choose a smaller image.");
	}
	const mimeType = normalizeMimeType(file);
	if (!mimeType) {
		throw new Error("Choose a JPG, PNG, WebP, HEIC, or HEIF image.");
	}
	return mimeType;
}
