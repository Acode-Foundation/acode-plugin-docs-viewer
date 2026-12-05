// @vitest-environment jsdom
import {
	createPdfAnnotationMove,
	updatePdfAnnotationMove,
	cleanupPdfAnnotationMove,
	type PdfAnnotationMoveState,
} from "../src/tools/pdf-editor/lib/pdfAnnotationMove";
import type { PdfPageState } from "../src/types/pdf";

it("moves annotations using the owning ShadowRoot and keeps the preview inside it", () => {
	const host = document.createElement("div");
	document.body.append(host);
	const root = host.attachShadow({ mode: "open" });
	const viewer = document.createElement("div");
	root.append(viewer);
	viewer.setPointerCapture = vi.fn();
	viewer.hasPointerCapture = () => false;
	const pages: PdfPageState[] = [0, 1].map((index) => ({
		id: `page-${index}`,
		sourceId: "source",
		sourceIndex: index,
		width: 200,
		height: 300,
		rotation: 0,
	}));
	const elements = pages.map((page, index) => {
		const element = document.createElement("div");
		element.className = "pdf-page";
		element.dataset.pageId = page.id;
		element.getBoundingClientRect = () =>
			new DOMRect(20, 50 + index * 300, 200, 300);
		viewer.append(element);
		return element;
	});
	const annotation = document.createElement("button");
	annotation.getBoundingClientRect = () => new DOMRect(40, 80, 80, 30);
	elements[0].append(annotation);
	host.getBoundingClientRect = () => new DOMRect(20, 50, 200, 600);
	const hitTest = vi.fn(() => elements[1]);
	Object.defineProperty(root, "elementFromPoint", { value: hitTest });
	const move: PdfAnnotationMoveState = createPdfAnnotationMove(
		{
			annotation: {
				id: "text",
				kind: "text",
				pageId: pages[0].id,
				text: "Review",
				color: "#000000",
				fontSize: 12,
				x: 0.1,
				y: 0.1,
				width: 0.4,
				height: 0.1,
			},
			element: annotation,
			page: pages[0],
			pointer: {
				clientX: 60,
				clientY: 90,
				pointerId: 1,
				isPrimary: true,
				button: 0,
			},
		},
		viewer,
		viewer,
	)!;
	expect(move.preview.getRootNode()).toBe(root);
	move.currentPointer = { x: 80, y: 400 };
	updatePdfAnnotationMove(move, viewer, pages);
	expect(hitTest).toHaveBeenCalledWith(80, 400);
	expect(move.targetElement).toBe(elements[1]);
	expect(move.transfer).toBeDefined();
	cleanupPdfAnnotationMove(move, viewer);
	expect(move.preview.isConnected).toBe(false);
	expect(annotation.style.visibility).toBe("");
	host.remove();
});
