import type { PdfPageState, PdfSignatureAnnotation } from "types/pdf";
import pdfSessionReducer, { createPdfSession } from "../pdfSessionReducer";

const pages: PdfPageState[] = [
	{
		id: "a",
		sourceId: "source-primary",
		sourceIndex: 0,
		rotation: 0,
		width: 600,
		height: 800,
	},
	{
		id: "b",
		sourceId: "source-primary",
		sourceIndex: 1,
		rotation: 0,
		width: 600,
		height: 800,
	},
	{
		id: "c",
		sourceId: "source-primary",
		sourceIndex: 2,
		rotation: 0,
		width: 600,
		height: 800,
	},
];

const signature: PdfSignatureAnnotation = {
	id: "signature-1",
	kind: "signature",
	pageId: "a",
	color: "#2563eb",
	imageDataUrl: "data:image/png;base64,signature",
	x: 0.2,
	y: 0.3,
	width: 0.4,
	height: 0.12,
};

test("manual reversions clear dirty state without confusing new files or an older write", () => {
	let state = createPdfSession(pages);
	state = pdfSessionReducer(state, {
		type: "add-annotation",
		annotation: signature,
	});
	const written = state;
	state = pdfSessionReducer(state, {
		type: "delete-annotation",
		annotationId: signature.id,
	});
	expect(state.dirty).toBe(false);
	state = pdfSessionReducer(state, { type: "mark-saved", snapshot: written });
	expect(state.dirty).toBe(true);
	state = pdfSessionReducer(state, { type: "undo" });
	expect(state.dirty).toBe(false);
	state = pdfSessionReducer(state, { type: "redo" });
	expect(state.dirty).toBe(true);
	let fresh = createPdfSession(pages, [], true);
	fresh = pdfSessionReducer(fresh, {
		type: "add-annotation",
		annotation: signature,
	});
	fresh = pdfSessionReducer(fresh, { type: "undo" });
	expect(fresh.dirty).toBe(true);
});

test("reorders, rotates, and deletes multiple stable pages", () => {
	let state = createPdfSession(pages);
	state = pdfSessionReducer(state, {
		type: "move-pages",
		pageIds: ["b", "c"],
		targetIndex: 0,
	});
	expect(state.pages.map((page) => page.id)).toEqual(["b", "c", "a"]);
	state = pdfSessionReducer(state, {
		type: "rotate-pages",
		pageIds: ["b", "c"],
		direction: "left",
	});
	expect(state.pages.slice(0, 2).map((page) => page.rotation)).toEqual([
		270, 270,
	]);
	state = pdfSessionReducer(state, { type: "delete-pages", pageIds: ["c"] });
	expect(state.pages.map((page) => page.id)).toEqual(["b", "a"]);
	expect(state.dirty).toBe(true);
});

test("rotates only the latest organizer selection", () => {
	let state = createPdfSession(pages);
	state = pdfSessionReducer(state, { type: "select-pages", pageIds: ["a"] });
	state = pdfSessionReducer(state, {
		type: "rotate-pages",
		pageIds: state.selectedPageIds,
		direction: "right",
	});
	state = pdfSessionReducer(state, { type: "select-pages", pageIds: ["b"] });
	state = pdfSessionReducer(state, {
		type: "rotate-pages",
		pageIds: state.selectedPageIds,
		direction: "left",
	});

	expect(state.pages.map((page) => page.rotation)).toEqual([90, 270, 0]);
	expect(state.selectedPageIds).toEqual(["b"]);
	expect(state.past).toHaveLength(2);
});

test("protects the final page and ignores unknown page ids", () => {
	const single = createPdfSession([pages[0]]);
	expect(
		pdfSessionReducer(single, { type: "delete-pages", pageIds: ["a"] }),
	).toBe(single);
	expect(
		pdfSessionReducer(single, { type: "delete-pages", pageIds: ["missing"] }),
	).toBe(single);
});

test("undoes and redoes edits while tracking the saved revision", () => {
	let state = createPdfSession(pages);
	state = pdfSessionReducer(state, {
		type: "rotate-pages",
		pageIds: ["a"],
		direction: "right",
	});
	state = pdfSessionReducer(state, { type: "mark-saved" });
	expect(state.dirty).toBe(false);
	state = pdfSessionReducer(state, { type: "undo" });
	expect(state.pages[0].rotation).toBe(0);
	expect(state.dirty).toBe(true);
	state = pdfSessionReducer(state, { type: "redo" });
	expect(state.pages[0].rotation).toBe(90);
	expect(state.dirty).toBe(false);
});

test("adds a page batch after the current page as one undo command", () => {
	const importedPages: PdfPageState[] = [
		{
			id: "joined-a",
			sourceId: "source-joined",
			sourceIndex: 0,
			rotation: 0,
			width: 400,
			height: 600,
		},
		{
			id: "joined-b",
			sourceId: "source-joined",
			sourceIndex: 1,
			rotation: 0,
			width: 400,
			height: 600,
		},
	];
	let state = pdfSessionReducer(createPdfSession(pages), {
		type: "add-pages",
		afterPageId: "b",
		pages: importedPages,
	});
	expect(state.pages.map((page) => page.id)).toEqual([
		"a",
		"b",
		"joined-a",
		"joined-b",
		"c",
	]);
	expect(state.past).toHaveLength(1);

	state = pdfSessionReducer(state, { type: "undo" });
	expect(state.pages).toEqual(pages);
	state = pdfSessionReducer(state, { type: "redo" });
	expect(state.pages.slice(2, 4)).toEqual(importedPages);
});

test("preserves surviving organizer selection through undo and redo", () => {
	let state = createPdfSession(pages);
	state = pdfSessionReducer(state, {
		type: "select-pages",
		pageIds: ["b", "c"],
	});
	state = pdfSessionReducer(state, {
		type: "move-pages",
		pageIds: state.selectedPageIds,
		targetIndex: 0,
	});

	state = pdfSessionReducer(state, { type: "undo" });
	expect(state.pages.map((page) => page.id)).toEqual(["a", "b", "c"]);
	expect(state.selectedPageIds).toEqual(["b", "c"]);

	state = pdfSessionReducer(state, { type: "redo" });
	expect(state.pages.map((page) => page.id)).toEqual(["b", "c", "a"]);
	expect(state.selectedPageIds).toEqual(["b", "c"]);
});

test("keeps only the latest one hundred undo commands", () => {
	let state = createPdfSession(pages);
	for (let index = 0; index < 120; index += 1) {
		state = pdfSessionReducer(state, {
			type: "rotate-pages",
			pageIds: ["a"],
			direction: "right",
		});
	}
	expect(state.past).toHaveLength(100);
});

test("groups a Pen session into one revision across pages", () => {
	let state = pdfSessionReducer(createPdfSession(pages), {
		type: "set-tool",
		tool: "pen",
	});
	state = appendStroke(state, "ink-a", "a", 0.1);
	const revision = state.revision;
	expect(state.dirty).toBe(true);
	expect(state.past).toHaveLength(1);
	expect(state.selectedAnnotationId).toBeUndefined();

	state = appendStroke(state, "ignored-id", "a", 0.3);
	state = appendStroke(state, "ink-b", "b", 0.5);
	state = pdfSessionReducer(state, {
		type: "update-ink-session-style",
		color: "#dc2626",
		width: 8,
	});

	expect(state.annotations).toHaveLength(2);
	expect(state.annotations[0]).toMatchObject({
		id: "ink-a",
		color: "#dc2626",
		strokeScale: 1,
		strokes: [expect.any(Array), expect.any(Array)],
		width: 8,
	});
	expect(state.annotations[1]).toMatchObject({
		id: "ink-b",
		color: "#dc2626",
		strokeScale: 1,
		strokes: [expect.any(Array)],
		width: 8,
	});
	expect(state.revision).toBe(revision);
	expect(state.past).toHaveLength(1);

	state = pdfSessionReducer(state, { type: "set-tool", tool: "select" });
	expect(state.activeTool).toBe("select");
	expect(state.inkSession).toBeUndefined();
	expect(state.revision).toBe(revision);

	state = pdfSessionReducer(state, { type: "undo" });
	expect(state.annotations).toHaveLength(0);
	state = pdfSessionReducer(state, { type: "redo" });
	expect(state.annotations).toHaveLength(2);
	expect(state.annotations[0]).toMatchObject({
		strokes: [expect.any(Array), expect.any(Array)],
	});
});

test("undoes and redoes a transformed grouped sketch in one command", () => {
	let state = pdfSessionReducer(createPdfSession(pages), {
		type: "set-tool",
		tool: "pen",
	});
	state = appendStroke(state, "ink-a", "a", 0.1);
	state = pdfSessionReducer(state, { type: "set-tool", tool: "select" });
	const sketch = state.annotations[0];
	if (sketch.kind !== "ink") throw new Error("Expected grouped sketch.");
	const transformed = {
		...sketch,
		strokeScale: 1.5,
		strokes: sketch.strokes.map((stroke) =>
			stroke.map((point) => ({ x: point.x + 0.1, y: point.y + 0.1 })),
		),
	};
	state = pdfSessionReducer(state, {
		type: "update-annotation",
		annotation: transformed,
	});
	expect(state.annotations[0]).toEqual(transformed);
	expect(state.past).toHaveLength(2);

	state = pdfSessionReducer(state, { type: "undo" });
	expect(state.annotations[0]).toEqual(sketch);
	state = pdfSessionReducer(state, { type: "redo" });
	expect(state.annotations[0]).toEqual(transformed);
});

test("moves an annotation between pages as one undoable command", () => {
	let state = pdfSessionReducer(createPdfSession(pages), {
		type: "add-annotation",
		annotation: signature,
		activateSelect: true,
	});
	const pastLength = state.past.length;
	state = pdfSessionReducer(state, {
		type: "update-annotation",
		annotation: { ...signature, pageId: "c", x: 0.4, y: 0.5 },
	});

	expect(state.annotations[0]).toEqual(
		expect.objectContaining({ pageId: "c", x: 0.4, y: 0.5 }),
	);
	expect(state.selectedAnnotationId).toBe(signature.id);
	expect(state.past).toHaveLength(pastLength + 1);

	state = pdfSessionReducer(state, { type: "undo" });
	expect(state.annotations[0]).toEqual(
		expect.objectContaining({ pageId: "a", x: signature.x, y: signature.y }),
	);
	state = pdfSessionReducer(state, { type: "redo" });
	expect(state.annotations[0]).toEqual(
		expect.objectContaining({ pageId: "c", x: 0.4, y: 0.5 }),
	);
});

test("starts a new Pen revision after save and ignores selection while drawing", () => {
	let state = pdfSessionReducer(createPdfSession(pages), {
		type: "set-tool",
		tool: "pen",
	});
	state = appendStroke(state, "ink-a", "a", 0.1);
	state = pdfSessionReducer(state, {
		type: "select-annotation",
		annotationId: "ink-a",
	});
	expect(state.selectedAnnotationId).toBeUndefined();

	state = pdfSessionReducer(state, { type: "mark-saved" });
	expect(state.dirty).toBe(false);
	expect(state.inkSession).toBeUndefined();
	state = appendStroke(state, "ink-after-save", "a", 0.4);
	expect(state.annotations).toHaveLength(2);
	expect(state.revision).toBe(2);
	expect(state.past).toHaveLength(2);

	state = pdfSessionReducer(state, { type: "set-tool", tool: "select" });
	state = pdfSessionReducer(state, {
		type: "select-annotation",
		annotationId: "ink-after-save",
	});
	expect(state.selectedAnnotationId).toBe("ink-after-save");
});

test("finishes annotation editing in Select without creating history", () => {
	let state = createPdfSession(pages);
	state = pdfSessionReducer(state, { type: "set-tool", tool: "pen" });
	state = pdfSessionReducer(state, {
		type: "add-annotation",
		annotation: signature,
	});
	const annotations = state.annotations;
	const past = state.past;
	const next = pdfSessionReducer(state, { type: "set-tool", tool: "select" });

	expect(next.selectedAnnotationId).toBeUndefined();
	expect(next.activeTool).toBe("select");
	expect(next.annotations).toBe(annotations);
	expect(next.past).toBe(past);
	expect(next.revision).toBe(state.revision);
	expect(next.dirty).toBe(state.dirty);
});

test("deselects an annotation without changing document history", () => {
	let state = pdfSessionReducer(createPdfSession(pages), {
		type: "add-annotation",
		annotation: signature,
		activateSelect: true,
	});
	const annotations = state.annotations;
	const past = state.past;
	const revision = state.revision;
	const dirty = state.dirty;
	state = pdfSessionReducer(state, { type: "select-annotation" });

	expect(state.activeTool).toBe("select");
	expect(state.selectedAnnotationId).toBeUndefined();
	expect(state.annotations).toBe(annotations);
	expect(state.past).toBe(past);
	expect(state.revision).toBe(revision);
	expect(state.dirty).toBe(dirty);
});

test("activates Select while retaining a newly placed movable annotation", () => {
	let state = createPdfSession(pages);
	state = pdfSessionReducer(state, { type: "set-tool", tool: "text" });
	state = pdfSessionReducer(state, {
		type: "add-annotation",
		annotation: signature,
		activateSelect: true,
	});

	expect(state.activeTool).toBe("select");
	expect(state.selectedAnnotationId).toBe(signature.id);
	expect(state.revision).toBe(1);
	expect(state.past).toHaveLength(1);
});

test("undoes and redoes a signature color and raster together", () => {
	let state = createPdfSession(pages);
	state = pdfSessionReducer(state, {
		type: "add-annotation",
		annotation: signature,
	});
	state = pdfSessionReducer(state, {
		type: "update-annotation",
		annotation: {
			...signature,
			color: "#1f2937",
			imageDataUrl: "data:image/png;base64,recolored",
		},
	});
	expect(state.annotations[0]).toMatchObject({
		color: "#1f2937",
		imageDataUrl: "data:image/png;base64,recolored",
	});

	state = pdfSessionReducer(state, { type: "undo" });
	expect(state.annotations[0]).toMatchObject({
		color: "#2563eb",
		imageDataUrl: signature.imageDataUrl,
	});

	state = pdfSessionReducer(state, { type: "redo" });
	expect(state.annotations[0]).toMatchObject({
		color: "#1f2937",
		imageDataUrl: "data:image/png;base64,recolored",
	});
});

test("starts a new document unsaved without creating undo history", () => {
	const state = createPdfSession(pages, [signature], true);

	expect(state.dirty).toBe(true);
	expect(state.savedRevision).toBe(-1);
	expect(state.revision).toBe(0);
	expect(state.past).toHaveLength(0);
	expect(state.annotations).toEqual([signature]);
});

function appendStroke(
	state: ReturnType<typeof createPdfSession>,
	annotationId: string,
	pageId: string,
	start: number,
) {
	return pdfSessionReducer(state, {
		type: "append-ink-stroke",
		annotationId,
		pageId,
		color: "#2563eb",
		points: [
			{ x: start, y: start },
			{ x: start + 0.1, y: start + 0.1 },
		],
		width: 4,
	});
}
