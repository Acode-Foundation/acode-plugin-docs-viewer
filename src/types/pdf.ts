import type { HexColor } from "types/color";

export type PdfEditorTool =
	| "select"
	| "highlight"
	| "pen"
	| "text"
	| "signature";

export type PdfAnnotationColor = HexColor;

export type PdfDocumentOrigin =
	| { kind: "opened" }
	| { kind: "recent"; recentId: string }
	| { kind: "new-blank" }
	| { kind: "new-scan" };

export interface PdfPoint {
	x: number;
	y: number;
}

export interface PdfBox extends PdfPoint {
	width: number;
	height: number;
}

export interface PdfTextPlacement {
	pageId: string;
	point: PdfPoint;
	rotation: PdfPageState["rotation"];
}

export interface PdfAnnotationIdentity {
	id: string;
	pageId: string;
}

export interface PdfAnnotationBase extends PdfAnnotationIdentity {
	color: PdfAnnotationColor;
}

export interface PdfHighlightAnnotation extends PdfAnnotationBase {
	kind: "highlight";
	rects: PdfBox[];
	opacity: 0.35;
}

export interface PdfInkAnnotation extends PdfAnnotationBase {
	kind: "ink";
	strokeScale: number;
	strokes: PdfPoint[][];
	width: 2 | 4 | 8;
}

export interface PdfInkSessionState {
	annotationIds: Record<string, string>;
	revision: number;
}

export interface PdfTextAnnotation extends PdfAnnotationBase, PdfBox {
	kind: "text";
	fontSize: number;
	text: string;
}

export interface PdfSignatureAnnotation extends PdfAnnotationBase, PdfBox {
	kind: "signature";
	imageDataUrl: string;
}

export interface PdfImageAnnotation extends PdfAnnotationIdentity, PdfBox {
	kind: "image";
	imageDataUrl: string;
}

export type PdfAnnotation =
	| PdfHighlightAnnotation
	| PdfInkAnnotation
	| PdfTextAnnotation
	| PdfSignatureAnnotation
	| PdfImageAnnotation;

export interface PdfPageState {
	id: string;
	sourceId: string;
	sourceIndex: number;
	sourceRotation?: 0 | 90 | 180 | 270;
	rotation: 0 | 90 | 180 | 270;
	width: number;
	height: number;
}

export interface PdfSource {
	file: File;
	name: string;
	size: number;
	pageCount: number;
	fingerprint: string;
	viewOnlyReason?: string;
}

export interface PdfDocumentState {
	pages: PdfPageState[];
	annotations: PdfAnnotation[];
	selectedAnnotationId?: string;
}

export interface PdfHistoryFrame extends PdfDocumentState {
	revision: number;
}

export interface PdfSessionState extends PdfDocumentState {
	activeTool: PdfEditorTool;
	dirty: boolean;
	future: PdfHistoryFrame[];
	inkSession?: PdfInkSessionState;
	nextRevision: number;
	past: PdfHistoryFrame[];
	revision: number;
	savedRevision: number;
	savedContent?: Pick<PdfDocumentState, "pages" | "annotations">;
	selectedPageIds: string[];
}

export interface PdfEditSummary {
	addedPageCount: number;
	annotationCount: number;
	deletedPageCount: number;
	reordered: boolean;
	rotatedPageCount: number;
}

export interface PdfExportSource {
	bytes: ArrayBuffer;
	id: string;
	primary: boolean;
}

export interface PdfExportRequest {
	id: number;
	kind: "export";
	preparedBytes?: ArrayBuffer;
	sources?: PdfExportSource[];
	pages: PdfPageState[];
	annotations: PdfAnnotation[];
}

export interface PdfValidateRequest {
	id: number;
	kind: "validate";
	bytes: ArrayBuffer;
}

export interface PdfExportProgress {
	id: number;
	kind: "progress";
	phase: "applying-edits" | "saving";
}

export interface PdfExportSuccess {
	id: number;
	kind: "success";
	bytes: ArrayBuffer;
}

export interface PdfValidateSuccess {
	id: number;
	kind: "valid";
}

export interface PdfExportFailure {
	id: number;
	kind: "error";
	error: string;
}

export type PdfExportResponse =
	| PdfExportProgress
	| PdfExportSuccess
	| PdfExportFailure
	| PdfValidateSuccess;

export type PdfWorkerRequest = PdfExportRequest | PdfValidateRequest;
