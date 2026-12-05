export type SupportedImageMimeType =
	| "image/heic"
	| "image/heif"
	| "image/jpeg"
	| "image/png"
	| "image/webp";

export interface ImageDimensions {
	width: number;
	height: number;
}

export interface ImageCropRect {
	height: number;
	width: number;
	x: number;
	y: number;
}

export type ImageOutputFormat = "jpeg" | "png" | "webp";

export type ImageRotation = 0 | 90 | 180 | 270;

export type ImageEditorTool = "compress" | "convert" | "crop" | "resize";

export interface ImageEditFrame {
	crop: ImageCropRect;
	flipHorizontal: boolean;
	flipVertical: boolean;
	format: ImageOutputFormat;
	height: number;
	quality: number;
	rotation: ImageRotation;
	width: number;
}

export interface ImageHistoryFrame {
	edit: ImageEditFrame;
	revision: number;
}

export interface ImageSessionState {
	cleanRevision: number;
	dirty: boolean;
	edit: ImageEditFrame;
	future: ImageHistoryFrame[];
	nextRevision: number;
	past: ImageHistoryFrame[];
	revision: number;
	source?: ImageSource;
}

export type ImageProcessPurpose =
	| "estimate"
	| "export"
	| "preview"
	| "target-size";

export interface ImageProcessRequest {
	edit: ImageEditFrame;
	file: File;
	id: number;
	maxEdge?: number;
	purpose: ImageProcessPurpose;
	sourceHeight: number;
	sourceWidth: number;
	targetBytes?: number;
}

export interface ImageProcessResult {
	blob: Blob;
	height: number;
	id: number;
	mimeType: string;
	purpose: ImageProcessPurpose;
	resolvedEdit?: ImageEditFrame;
	targetStatus?: "ready" | "unreachable";
	width: number;
}

export type ImageTargetSizeResult =
	| {
			edit: ImageEditFrame;
			size: number;
			status: "ready";
	  }
	| {
			minimumSize: number;
			status: "unreachable";
	  };

export interface ImageProcessError {
	error: string;
	id: number;
	purpose: ImageProcessPurpose;
}

export type ImageWorkerResponse = ImageProcessResult | ImageProcessError;

export interface ImageSource extends ImageDimensions {
	file: File;
	name: string;
	mimeType: SupportedImageMimeType;
	previewUrl: string;
	size: number;
}
