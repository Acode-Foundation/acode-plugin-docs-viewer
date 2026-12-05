// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { openSlides } from "../../src/engines/runtime/slides";
import type { EditorSession } from "../../src/engines/types";

vi.mock("../../src/engines/runtime/bridge", () => ({ serve: vi.fn() }));
vi.mock("vue", () => ({
	createApp: () => ({ mount: vi.fn(), unmount: vi.fn() }),
}));
vi.mock("pptist/views/Editor/Canvas/Operate/ResizeHandler.vue", () => ({
	default: {},
}));
vi.mock("../../src/office/SlideScene", () => ({ SlideScene: () => null }));
vi.mock("../../src/office/OfficeSlideThumbnails", () => ({
	default: () => null,
}));
vi.mock("../../src/office/presentationModel", () => ({
	readPresentation: async () => ({
		model: {
			size: { width: 720, height: 405 },
			slides: [
				{
					id: "slide-1",
					notes: "",
					objects: [
						{
							id: "object-1",
							kind: "shape",
							left: 20,
							top: 20,
							width: 300,
							height: 100,
							rotate: 0,
							html: "<p>Selected text</p>",
						},
					],
				},
			],
		},
	}),
	presentationDeck: () => ({ slides: [{ elements: [] }] }),
}));
vi.mock("pptist/utils/prosemirror", async () => {
	const { DOMParser, Schema } = await import("prosemirror-model");
	const { EditorState } = await import("prosemirror-state");
	const { EditorView } = await import("prosemirror-view");
	const { schema: basic } = await import("prosemirror-schema-basic");
	const { default: marks } =
		await import("pptist/utils/prosemirror/schema/marks");
	const schema = new Schema({
		nodes: basic.spec.nodes.update("paragraph", {
			...basic.nodes.paragraph.spec,
			attrs: { align: { default: null } },
			parseDOM: [
				{
					tag: "p",
					getAttrs: (node: HTMLElement) => ({
						align: node.style.textAlign || null,
					}),
				},
			],
			toDOM: (node: { attrs: Record<string, unknown> }) => [
				"p",
				{ style: `text-align:${node.attrs.align || "left"}` },
				0,
			],
		}),
		marks,
	});
	vi.spyOn(EditorView.prototype, "posAtCoords").mockReturnValue({
		pos: 1,
		inside: 0,
		affinity: 0,
	});
	const createDocument = (html: string) => {
		const wrapper = document.createElement("div");
		wrapper.innerHTML = html;
		return DOMParser.fromSchema(schema).parse(wrapper);
	};
	return {
		createDocument,
		initProsemirrorEditor: (
			container: HTMLElement,
			html: string,
			props: object,
		) =>
			new EditorView(container, {
				state: EditorState.create({ schema, doc: createDocument(html) }),
				...props,
			}),
	};
});

let session: EditorSession;

beforeAll(() => {
	Object.defineProperty(globalThis, "ResizeObserver", {
		configurable: true,
		value: class {
			observe() {}
			disconnect() {}
		},
	});
	Object.defineProperty(globalThis, "PointerEvent", {
		configurable: true,
		value: MouseEvent,
	});
	Object.defineProperty(globalThis, "CSS", {
		configurable: true,
		value: { escape: (value: string) => value },
	});
	HTMLElement.prototype.setPointerCapture = vi.fn();
	HTMLElement.prototype.releasePointerCapture = vi.fn();
	HTMLElement.prototype.scrollTo = vi.fn();
	// jsdom has no hit testing; ProseMirror falls back when nothing is found.
	for (const root of [
		Document.prototype,
		ShadowRoot.prototype,
	] as unknown as Array<{
		elementFromPoint?: () => Element | null;
	}>)
		root.elementFromPoint ??= () => null;
});

beforeEach(async () => {
	document.body.innerHTML = '<div id="editor"></div>';
	await act(async () => {
		session = await openSlides({
			bytes: new ArrayBuffer(0),
			name: "Test.pptx",
			readOnly: false,
		});
	});
	await act(async () => {
		fireEvent.pointerDown(
			document.querySelector("[data-slide-object]") as HTMLElement,
			{
				button: 0,
			},
		);
		fireEvent.pointerUp(window, { button: 0 });
	});
});

afterEach(() => act(() => session.dispose()));

test("keeps object handles and delete available through consecutive formatting changes", async () => {
	for (const [action, value] of [
		["text-color", "#dc2626"],
		["bold"],
		["underline"],
		["font-family", "Georgia"],
		["align-center"],
		["fill-color", "#fde047"],
		["object-geometry", { width: 320 }],
	] as const) {
		await act(async () => {
			await session.execute(action, value);
		});
		expect(session.getState().selection).toEqual({
			kind: "object",
			id: "object-1",
		});
		expect(session.getState().capabilities["delete-object"]?.enabled).toBe(
			true,
		);
		expect(
			screen.getByRole("button", { name: "Resize right-bottom" }),
		).toBeTruthy();
		expect(screen.getByRole("button", { name: "Rotate object" })).toBeTruthy();
	}
	expect(session.getState().capabilities.bold?.selected).toBe(true);
	expect(session.getState().capabilities.underline?.selected).toBe(true);
	expect(session.getState().capabilities["align-center"]?.selected).toBe(true);
	const selection = await session.captureSelection();
	expect(selection.value).toMatchObject({
		color: "rgb(220, 38, 38)",
		fontFamily: expect.stringContaining("Georgia"),
	});
	await act(async () => {
		fireEvent.pointerDown(
			document.querySelector(".slide-stage") as HTMLElement,
		);
	});
	expect(screen.queryByRole("button", { name: "Rotate object" })).toBeNull();
	expect(session.getState().capabilities["delete-object"]).toBeUndefined();
});

test("preserves inline text editing and its text selection when formatting", async () => {
	await act(async () => {
		fireEvent.pointerDown(
			document.querySelector("[data-slide-object]") as HTMLElement,
			{
				button: 0,
			},
		);
		fireEvent.pointerUp(window, { button: 0 });
	});
	expect(session.getState().selection?.kind).toBe("text");
	await act(async () => {
		await session.clipboard?.("selectall", await session.captureSelection());
	});
	const selection = (await session.captureSelection()).value as {
		anchor: number;
		head: number;
	};
	expect(selection.anchor).not.toBe(selection.head);
	await act(async () => {
		await session.execute("text-color", "#dc2626");
	});
	expect(session.getState().selection?.kind).toBe("text");
	expect((await session.captureSelection()).value).toMatchObject({
		anchor: selection.anchor,
		head: selection.head,
		editing: "object-1",
	});
	expect(document.querySelector(".ProseMirror")).not.toBeNull();
});
