import equal from "fast-deep-equal";
import type {
	PdfAnnotation,
	PdfAnnotationColor,
	PdfDocumentState,
	PdfEditorTool,
	PdfHistoryFrame,
	PdfInkAnnotation,
	PdfPageState,
	PdfPoint,
	PdfSessionState,
} from "types/pdf";

const HISTORY_LIMIT = 100;

export type PdfSessionAction =
	| { type: "restore"; snapshot: PdfSessionState }
	| {
			type: "reset";
			annotations?: PdfAnnotation[];
			pages: PdfPageState[];
			unsaved?: boolean;
	  }
	| { type: "set-tool"; tool: PdfEditorTool }
	| { type: "select-pages"; pageIds: string[] }
	| { type: "select-annotation"; annotationId?: string }
	| {
			type: "append-ink-stroke";
			annotationId: string;
			pageId: string;
			points: PdfPoint[];
			color: PdfAnnotationColor;
			width: PdfInkAnnotation["width"];
	  }
	| {
			type: "update-ink-session-style";
			color: PdfAnnotationColor;
			width: PdfInkAnnotation["width"];
	  }
	| { type: "move-pages"; pageIds: string[]; targetIndex: number }
	| { type: "rotate-pages"; pageIds: string[]; direction: "left" | "right" }
	| { type: "delete-pages"; pageIds: string[] }
	| { type: "add-pages"; afterPageId: string; pages: PdfPageState[] }
	| {
			type: "add-annotation";
			annotation: PdfAnnotation;
			activateSelect?: boolean;
	  }
	| { type: "update-annotation"; annotation: PdfAnnotation }
	| { type: "delete-annotation"; annotationId: string }
	| {
			type: "mark-saved";
			snapshot?: Pick<PdfSessionState, "pages" | "annotations" | "revision">;
	  }
	| { type: "undo" }
	| { type: "redo" };

export function createPdfSession(
	pages: PdfPageState[],
	annotations: PdfAnnotation[] = [],
	unsaved = false,
): PdfSessionState {
	return {
		pages,
		annotations,
		activeTool: "select",
		dirty: unsaved,
		future: [],
		nextRevision: 1,
		past: [],
		revision: 0,
		savedRevision: unsaved ? -1 : 0,
		savedContent: unsaved ? undefined : { pages, annotations },
		selectedPageIds: [],
	};
}

export default function pdfSessionReducer(
	state: PdfSessionState,
	action: PdfSessionAction,
): PdfSessionState {
	switch (action.type) {
		case "restore":
			return {
				...action.snapshot,
				past: [],
				future: [],
				selectedAnnotationId: undefined,
				selectedPageIds: [],
				inkSession: undefined,
				activeTool: "select",
			};
		case "reset":
			return createPdfSession(action.pages, action.annotations, action.unsaved);
		case "set-tool":
			return {
				...state,
				activeTool: action.tool,
				inkSession: action.tool === "pen" ? state.inkSession : undefined,
				selectedAnnotationId: undefined,
			};
		case "select-pages":
			return { ...state, selectedPageIds: action.pageIds };
		case "select-annotation":
			return state.activeTool === "select"
				? { ...state, selectedAnnotationId: action.annotationId }
				: state;
		case "append-ink-stroke":
			return appendInkStroke(state, action);
		case "update-ink-session-style":
			return updateInkSessionStyle(state, action.color, action.width);
		case "move-pages":
			return commit(state, {
				...documentState(state),
				pages: movePages(state.pages, action.pageIds, action.targetIndex),
			});
		case "rotate-pages":
			return commit(state, {
				...documentState(state),
				pages: rotatePages(state.pages, action.pageIds, action.direction),
			});
		case "delete-pages":
			return deletePages(state, action.pageIds);
		case "add-pages":
			return addPages(state, action.afterPageId, action.pages);
		case "add-annotation": {
			const next = commit(state, {
				...documentState(state),
				annotations: [...state.annotations, action.annotation],
				selectedAnnotationId: action.activateSelect
					? action.annotation.id
					: state.selectedAnnotationId,
			});
			return action.activateSelect ? { ...next, activeTool: "select" } : next;
		}
		case "update-annotation":
			if (
				!state.annotations.some(
					(annotation) => annotation.id === action.annotation.id,
				)
			)
				return state;
			return commit(state, {
				...documentState(state),
				annotations: state.annotations.map((annotation) =>
					annotation.id === action.annotation.id
						? action.annotation
						: annotation,
				),
			});
		case "delete-annotation":
			return commit(state, {
				...documentState(state),
				annotations: state.annotations.filter(
					(annotation) => annotation.id !== action.annotationId,
				),
				selectedAnnotationId: undefined,
			});
		case "mark-saved":
			return {
				...state,
				dirty: !samePdfContent(state, action.snapshot || state),
				savedContent: action.snapshot || {
					pages: state.pages,
					annotations: state.annotations,
				},
				inkSession: undefined,
				savedRevision: action.snapshot?.revision ?? state.revision,
			};
		case "undo":
			return restoreHistory(state, "past");
		case "redo":
			return restoreHistory(state, "future");
	}
}

function appendInkStroke(
	state: PdfSessionState,
	action: Extract<PdfSessionAction, { type: "append-ink-stroke" }>,
) {
	if (state.activeTool !== "pen" || action.points.length < 2) return state;
	const currentSession =
		state.inkSession?.revision === state.revision
			? state.inkSession
			: undefined;
	const currentAnnotationId = currentSession?.annotationIds[action.pageId];
	const currentAnnotation = state.annotations.find(
		(annotation): annotation is PdfInkAnnotation =>
			annotation.id === currentAnnotationId && annotation.kind === "ink",
	);
	if (currentSession && currentAnnotation) {
		return {
			...state,
			annotations: state.annotations.map((annotation) =>
				annotation.id === currentAnnotation.id
					? {
							...currentAnnotation,
							strokes: [...currentAnnotation.strokes, action.points],
						}
					: annotation,
			),
		};
	}
	const annotation: PdfInkAnnotation = {
		id: action.annotationId,
		kind: "ink",
		pageId: action.pageId,
		color: action.color,
		strokeScale: 1,
		strokes: [action.points],
		width: action.width,
	};
	if (currentSession) {
		return {
			...state,
			annotations: [...state.annotations, annotation],
			inkSession: {
				...currentSession,
				annotationIds: {
					...currentSession.annotationIds,
					[action.pageId]: annotation.id,
				},
			},
		};
	}
	const next = commit(state, {
		...documentState(state),
		annotations: [...state.annotations, annotation],
		selectedAnnotationId: undefined,
	});
	return {
		...next,
		activeTool: "pen" as const,
		inkSession: {
			annotationIds: { [action.pageId]: annotation.id },
			revision: next.revision,
		},
	};
}

function updateInkSessionStyle(
	state: PdfSessionState,
	color: PdfAnnotationColor,
	width: PdfInkAnnotation["width"],
) {
	const session =
		state.activeTool === "pen" && state.inkSession?.revision === state.revision
			? state.inkSession
			: undefined;
	if (!session) return state;
	const annotationIds = new Set(Object.values(session.annotationIds));
	let changed = false;
	const annotations = state.annotations.map((annotation) => {
		if (
			annotation.kind !== "ink" ||
			!annotationIds.has(annotation.id) ||
			(annotation.color === color && annotation.width === width)
		)
			return annotation;
		changed = true;
		return { ...annotation, color, width };
	});
	return changed ? { ...state, annotations } : state;
}

function addPages(
	state: PdfSessionState,
	afterPageId: string,
	pages: PdfPageState[],
) {
	if (!pages.length) return state;
	const existingIds = new Set(state.pages.map((page) => page.id));
	if (pages.some((page) => existingIds.has(page.id))) return state;
	const currentIndex = state.pages.findIndex((page) => page.id === afterPageId);
	const insertionIndex =
		currentIndex < 0 ? state.pages.length : currentIndex + 1;
	return commit(state, {
		...documentState(state),
		pages: [
			...state.pages.slice(0, insertionIndex),
			...pages,
			...state.pages.slice(insertionIndex),
		],
	});
}

export function createAnnotationId() {
	if (typeof crypto !== "undefined" && "randomUUID" in crypto)
		return crypto.randomUUID();
	return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function hasPageStructureChanges(
	pages: PdfPageState[],
	sourcePageCount: number,
) {
	return (
		pages.length !== sourcePageCount ||
		pages.some((page, index) => page.sourceIndex !== index)
	);
}

function commit(
	state: PdfSessionState,
	next: PdfDocumentState,
): PdfSessionState {
	if (
		samePdfContent(next, state) &&
		next.selectedAnnotationId === state.selectedAnnotationId
	)
		return state;
	const revision = state.nextRevision;
	return {
		...state,
		...next,
		dirty: !samePdfContent(next, state.savedContent),
		future: [],
		inkSession: undefined,
		nextRevision: revision + 1,
		past: [...state.past, historyFrame(state)].slice(-HISTORY_LIMIT),
		revision,
	};
}

function deletePages(state: PdfSessionState, pageIds: string[]) {
	const existingIds = new Set(state.pages.map((page) => page.id));
	const deletedIds = new Set(pageIds.filter((id) => existingIds.has(id)));
	if (!deletedIds.size || state.pages.length - deletedIds.size < 1)
		return state;
	return {
		...commit(state, {
			pages: state.pages.filter((page) => !deletedIds.has(page.id)),
			annotations: state.annotations.filter(
				(annotation) => !deletedIds.has(annotation.pageId),
			),
			selectedAnnotationId: undefined,
		}),
		selectedPageIds: [],
	};
}

function movePages(
	pages: PdfPageState[],
	pageIds: string[],
	targetIndex: number,
) {
	const movingIds = new Set(pageIds);
	const moving = pages.filter((page) => movingIds.has(page.id));
	if (!moving.length) return pages;
	const remaining = pages.filter((page) => !movingIds.has(page.id));
	const removedBeforeTarget = pages
		.slice(0, targetIndex)
		.filter((page) => movingIds.has(page.id)).length;
	const insertionIndex = Math.max(
		0,
		Math.min(remaining.length, targetIndex - removedBeforeTarget),
	);
	const moved = [
		...remaining.slice(0, insertionIndex),
		...moving,
		...remaining.slice(insertionIndex),
	];
	return moved.every((page, index) => page.id === pages[index].id)
		? pages
		: moved;
}

function rotatePages(
	pages: PdfPageState[],
	pageIds: string[],
	direction: "left" | "right",
) {
	const selectedIds = new Set(pageIds);
	if (!pages.some((page) => selectedIds.has(page.id))) return pages;
	const amount = direction === "right" ? 90 : 270;
	return pages.map((page) =>
		selectedIds.has(page.id)
			? {
					...page,
					rotation: ((page.rotation + amount) %
						360) as PdfPageState["rotation"],
				}
			: page,
	);
}

function restoreHistory(
	state: PdfSessionState,
	source: "past" | "future",
): PdfSessionState {
	const stack = state[source];
	const frame = stack[stack.length - 1];
	if (!frame) return state;
	const destination = source === "past" ? "future" : "past";
	const survivingPageIds = new Set(frame.pages.map((page) => page.id));
	return {
		...state,
		...frame,
		[source]: stack.slice(0, -1),
		[destination]: [...state[destination], historyFrame(state)].slice(
			-HISTORY_LIMIT,
		),
		dirty: !samePdfContent(frame, state.savedContent),
		inkSession: undefined,
		selectedAnnotationId: undefined,
		selectedPageIds: state.selectedPageIds.filter((pageId) =>
			survivingPageIds.has(pageId),
		),
	};
}

function documentState(state: PdfDocumentState): PdfDocumentState {
	return {
		pages: state.pages,
		annotations: state.annotations,
		selectedAnnotationId: state.selectedAnnotationId,
	};
}

function historyFrame(state: PdfSessionState): PdfHistoryFrame {
	return { ...documentState(state), revision: state.revision };
}

function samePdfContent(
	a: Pick<PdfDocumentState, "pages" | "annotations">,
	b?: Pick<PdfDocumentState, "pages" | "annotations">,
) {
	return !!b && equal(a.pages, b.pages) && equal(a.annotations, b.annotations);
}
