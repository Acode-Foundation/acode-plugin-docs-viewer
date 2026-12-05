// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useRef, useState } from "react";
import usePdfZoomController from "../src/tools/pdf-editor/usePdfZoomController";
import { capturePdfZoomAnchor } from "../src/tools/pdf-editor/lib/pdfZoom";
import {
	constrainPdfViewportOffset,
	createPdfLiveZoomPreview,
	restorePdfViewportAnchor,
} from "../src/tools/pdf-editor/lib/pdfLiveZoom";

const bounds = (left: number, top: number, width: number, height: number) =>
	({
		left,
		top,
		width,
		height,
		right: left + width,
		bottom: top + height,
	}) as DOMRect;
let notify: () => void;
beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(fn: () => void) {
				notify = fn;
			}
			observe() {}
			disconnect() {}
		},
	);
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});
function geometry() {
	const container = document.createElement("div"),
		surface = document.createElement("div"),
		pages = document.createElement("div"),
		page = document.createElement("div");
	page.dataset.pageId = "one";
	document.body.append(container);
	container.append(surface);
	surface.append(pages);
	pages.append(page);
	let width = 400,
		height = 600,
		hidden = false;
	vi.spyOn(container, "getBoundingClientRect").mockImplementation(() =>
		hidden ? bounds(0, 0, 0, 0) : bounds(20, 50, width, height),
	);
	const pageBounds = () => {
		if (hidden) return bounds(0, 0, 0, 0);
		const values = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(
			pages.style.transform,
		);
		return bounds(
			20 - container.scrollLeft + Number(values?.[1] || 0),
			50 - container.scrollTop + Number(values?.[2] || 0),
			800,
			1400,
		);
	};
	vi.spyOn(pages, "getBoundingClientRect").mockImplementation(pageBounds);
	vi.spyOn(page, "getBoundingClientRect").mockImplementation(pageBounds);
	return {
		container,
		surface,
		pages,
		page,
		hide: (value: boolean) => {
			hidden = value;
		},
		resize: (nextWidth = 300, nextHeight = 450) => {
			width = nextWidth;
			height = nextHeight;
		},
	};
}
it("never creates anchors or accumulates offsets from hidden, detached or invalid page geometry", () => {
	const g = geometry();
	const anchor = capturePdfZoomAnchor(g.container)!;
	g.hide(true);
	let offset = { x: 0, y: 0 };
	for (let i = 0; i < 5; i++)
		offset = constrainPdfViewportOffset(g.container, g.pages, offset);
	expect(offset).toEqual({ x: 0, y: 0 });
	expect(g.pages.style.transform).toBe("");
	expect(capturePdfZoomAnchor(g.container)).toBeUndefined();
	expect(restorePdfViewportAnchor(g.container, g.pages, anchor, offset)).toBe(
		offset,
	);
	expect(
		createPdfLiveZoomPreview(
			g.container,
			g.surface,
			g.pages,
			anchor,
			100,
			offset,
		),
	).toBeUndefined();
	g.hide(false);
	g.container.remove();
	expect(capturePdfZoomAnchor(g.container)).toBeUndefined();
	document.body.append(g.container);
	vi.mocked(g.page.getBoundingClientRect).mockReturnValue(
		bounds(NaN, 0, 200, 200),
	);
	expect(capturePdfZoomAnchor(g.container)).toBeUndefined();
});
it("preserves each PDF reading position through repeated hide/show and restores its anchor after viewport resizing", async () => {
	const g = geometry();
	let api!: ReturnType<typeof usePdfZoomController>;
	function Controller() {
		const c = useRef(g.container),
			s = useRef(g.surface),
			p = useRef(g.pages);
		const [zoom, setZoom] = useState(100);
		api = usePdfZoomController(c, s, p, zoom, setZoom);
		return <output>{zoom}</output>;
	}
	const view = render(<Controller />);
	// The toolbar appears during initial layout; it must not create a pan offset.
	g.resize(400, 550);
	act(() => notify());
	g.container.scrollLeft = 73;
	g.container.scrollTop = 420;
	act(() => g.container.dispatchEvent(new Event("scroll")));
	await act(() => vi.advanceTimersByTimeAsync(40));
	expect([g.container.scrollLeft, g.container.scrollTop]).toEqual([73, 420]);
	expect(g.pages.style.transform).toBe("");
	for (let i = 0; i < 3; i++) {
		g.hide(true);
		act(() => notify());
		g.container.scrollLeft = 0;
		g.container.scrollTop = 0;
		g.hide(false);
		act(() => notify());
		await act(() => vi.advanceTimersByTimeAsync(80));
		expect([g.container.scrollLeft, g.container.scrollTop]).toEqual([73, 420]);
		expect(g.pages.style.transform).toBe("");
	}
	const anchor = capturePdfZoomAnchor(g.container)!;
	g.hide(true);
	act(() => notify());
	g.resize();
	g.hide(false);
	act(() => notify());
	await act(() => vi.advanceTimersByTimeAsync(80));
	const after = capturePdfZoomAnchor(g.container)!;
	expect(after.pageX).toBeCloseTo(anchor.pageX);
	expect(after.pageY).toBeCloseTo(anchor.pageY);
	act(() => {
		api.updatePointer(
			{
				pointerType: "touch",
				pointerId: 1,
				clientX: 100,
				clientY: 200,
				currentTarget: g.container,
				preventDefault() {},
			} as any,
			"down",
		);
		api.updatePointer(
			{
				pointerType: "touch",
				pointerId: 2,
				clientX: 200,
				clientY: 200,
				currentTarget: g.container,
				preventDefault() {},
			} as any,
			"down",
		);
	});
	expect(api.navigationGesture.active).toBe(true);
	g.hide(true);
	act(() => notify());
	await act(() => vi.advanceTimersByTimeAsync(80));
	expect(api.navigationGesture.active).toBe(false);
	expect(g.surface.hasAttribute("data-live-zoom")).toBe(false);
	expect(view.getByText("100")).toBeTruthy();
});

it("turns a leftover zoom offset into scroll, so one-finger panning can reach every edge", () => {
	const g = geometry();
	g.container.scrollLeft = 100;
	g.container.scrollTop = 200;
	const before = g.page.getBoundingClientRect();
	g.pages.style.transform = "translate3d(30px, 25px, 0) scale(1)";
	const shifted = g.page.getBoundingClientRect();
	expect(
		constrainPdfViewportOffset(g.container, g.pages, { x: 30, y: 25 }),
	).toEqual({ x: 0, y: 0 });
	expect(g.pages.style.transform).toBe("");
	expect([g.container.scrollLeft, g.container.scrollTop]).toEqual([70, 175]);
	// The page stays where the gesture left it; only the mechanism changes.
	expect(g.page.getBoundingClientRect().left).toBe(shifted.left);
	expect(g.page.getBoundingClientRect().top).toBe(shifted.top);
	expect(shifted.left).not.toBe(before.left);
});
