import { history, undo, undoDepth } from "prosemirror-history";
import { Schema } from "prosemirror-model";
import { EditorState, NodeSelection, TextSelection } from "prosemirror-state";
import {
	selectedWordObject,
	imageResize,
	moveInlineImage,
	transformWordImage,
} from "../src/engines/runtime/wordObjects";
const schema = new Schema({
	nodes: {
		doc: { content: "block+" },
		paragraph: { group: "block", content: "text*" },
		image: { group: "block", atom: true },
		table: { group: "block", content: "tableRow+" },
		tableRow: { content: "tableCell+" },
		tableCell: { content: "paragraph+" },
		text: {},
	},
});
const p = (text = "") =>
	schema.node("paragraph", null, text ? schema.text(text) : undefined);
const table = schema.node("table", null, [
	schema.node("tableRow", null, [
		schema.node("tableCell", null, [p("A")]),
		schema.node("tableCell", null, [p("B")]),
	]),
]);
const doc = schema.node("doc", null, [schema.node("image"), p("text"), table]);
function object(selection: unknown) {
	return selectedWordObject({ state: { doc, selection } } as any);
}
it("offers deletion only for images and whole tables, never ordinary text or partial cells", () => {
	expect(object(NodeSelection.create(doc, 0))).toBe("node");
	expect(object(NodeSelection.create(doc, 1))).toBeUndefined();
	expect(object(TextSelection.create(doc, 2, 4))).toBeUndefined();
	const tablePos = 1 + p("text").nodeSize;
	expect(object(NodeSelection.create(doc, tablePos))).toBe("node");
	const position = doc.resolve(tablePos + 3);
	expect(
		object({ toJSON: () => ({ type: "cell" }), ranges: [{ $from: position }] }),
	).toBeUndefined();
	expect(
		object({
			toJSON: () => ({ type: "cell" }),
			ranges: [{ $from: position }, { $from: position }],
		}),
	).toBe("table");
});

function imageFixture() {
	const model = new Schema({
		nodes: {
			doc: { content: "paragraph+" },
			paragraph: { content: "inline*" },
			text: { group: "inline" },
			image: {
				inline: true,
				group: "inline",
				attrs: {
					sdImageId: { default: null },
					src: { default: null },
					size: { default: null },
					anchorData: { default: null },
					marginOffset: { default: null },
					wrap: { default: null },
				},
			},
		},
		marks: { bold: {} },
	});
	const image = model.node(
		"image",
		{
			sdImageId: "preserve-id",
			src: "embedded.png",
			size: { width: 120, height: 80 },
		},
		undefined,
		[model.mark("bold")],
	);
	const doc = model.node("doc", null, [
		model.node("paragraph", null, [image, model.text("first")]),
		model.node("paragraph", null, model.text("second")),
	]);
	let state = EditorState.create({
		doc,
		selection: NodeSelection.create(doc, 1),
		plugins: [history()],
	});
	const dispatch = (tr: typeof state.tr) => {
		state = state.apply(tr);
	};
	const editor = {
		get state() {
			return state;
		},
		dispatch,
		commands: {
			updateAttributes: (_: string, attrs: object) => {
				const pos = state.selection.from,
					node = state.doc.nodeAt(pos)!;
				dispatch(
					state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }),
				);
				return true;
			},
		},
	};
	return {
		editor: editor as any,
		state: () => state,
		image,
		undo: () => undo(state, dispatch),
	};
}
it("projects each resize corner continuously around its opposite corner at zoom", () => {
	const rect = { left: 40, top: 30, width: 200, height: 100 };
	expect(imageResize(rect, "se", -50, 0, 2)).toEqual({
		left: 40,
		top: 30,
		width: 160,
		height: 80,
	});
	expect(imageResize(rect, "se", -10, 20, 2)).toEqual(rect);
	for (const corner of ["nw", "ne", "sw", "se"]) {
		const west = corner.endsWith("w"),
			north = corner.startsWith("n");
		for (const step of [-1, 0, 0.25, 1]) {
			const result = imageResize(
				rect,
				corner,
				(west ? -50 : 50) * step,
				(north ? -25 : 25) * step,
				2,
			);
			expect(result.width / result.height).toBe(2);
			expect(result.width).toBe(200 + 50 * step);
			expect(result.left + (west ? result.width : 0)).toBe(
				rect.left + (west ? rect.width : 0),
			);
			expect(result.top + (north ? result.height : 0)).toBe(
				rect.top + (north ? rect.height : 0),
			);
		}
	}
});
it("moves an inline image without losing identity, marks or surrounding text, with one undo", () => {
	const f = imageFixture(),
		original = f.state().doc;
	moveInlineImage(f.editor, 12);
	expect(f.state().selection.toJSON()).toEqual({ type: "node", anchor: 11 });
	expect(f.state().doc.nodeAt(11)?.eq(f.image)).toBe(true);
	expect(f.state().doc.textContent).toBe(original.textContent);
	expect(undoDepth(f.state())).toBe(1);
	f.undo();
	expect(f.state().doc.eq(original)).toBe(true);
	moveInlineImage(f.editor, 0);
	expect(f.state().doc.eq(original)).toBe(true);
});
it("commits floating size and position together and retains selection and one-step undo", () => {
	const f = imageFixture(),
		original = f.state().doc;
	transformWordImage(
		f.editor,
		{ width: 180, height: 120 },
		{ left: 80, top: 60 },
	);
	expect(f.state().selection.toJSON()).toEqual({ type: "node", anchor: 1 });
	const node = f.state().doc.nodeAt(1)!;
	expect(node.attrs).toMatchObject({
		sdImageId: "preserve-id",
		src: "embedded.png",
		size: { width: 180, height: 120 },
		marginOffset: { horizontal: 80, top: 60 },
	});
	expect(node.marks).toEqual(f.image.marks);
	expect(undoDepth(f.state())).toBe(1);
	f.undo();
	expect(f.state().doc.eq(original)).toBe(true);
	transformWordImage(f.editor, { width: 150, height: 100 }, undefined);
	expect(f.state().doc.nodeAt(1)?.attrs.marginOffset).toEqual(
		f.image.attrs.marginOffset,
	);
	expect(f.state().doc.nodeAt(1)?.attrs.anchorData).toEqual(
		f.image.attrs.anchorData,
	);
	expect(undoDepth(f.state())).toBe(1);
	f.undo();
	expect(f.state().doc.eq(original)).toBe(true);
});

it("updates imported drawing geometry for export without discarding media or extension metadata", async () => {
	const { syncImageDrawing } =
		await import("../src/engines/runtime/wordImageDrawing");
	const graphic = {
		name: "a:graphic",
		elements: [
			{
				name: "a:xfrm",
				attributes: { rot: "0" },
				elements: [{ name: "a:ext", attributes: { cx: "1", cy: "2" } }],
			},
			{ name: "a:blip", attributes: { "r:embed": "rId7" } },
		],
	};
	const extension = {
		name: "wp:extLst",
		elements: [{ name: "custom", attributes: { preserve: "yes" } }],
	};
	const current = {
		isAnchor: false,
		wrap: { type: "Inline" },
		drawingChildOrder: ["wp:extent", "a:graphic", "wp:extLst"],
		originalDrawingChildren: [
			{ index: 1, xml: graphic },
			{ index: 2, xml: extension },
		],
	};
	const saved = syncImageDrawing(current, {
		isAnchor: true,
		wrap: { type: "None", attrs: { behindDoc: true } },
		anchorData: {
			hRelativeFrom: "page",
			vRelativeFrom: "page",
			behindDoc: true,
		},
		marginOffset: { horizontal: 40, top: 80 },
		size: { width: 120, height: 60 },
	});
	expect(saved.originalAttributes).toMatchObject({
		behindDoc: "1",
		simplePos: "0",
	});
	const nodes = saved.originalDrawingChildren.map((entry: any) => entry.xml);
	expect(
		nodes.find((n: any) => n.name === "wp:positionH").elements[0].elements[0]
			.text,
	).toBe("381000");
	expect(
		nodes.find((n: any) => n.name === "a:graphic").elements[0].elements[0]
			.attributes,
	).toEqual({ cx: "1143000", cy: "571500" });
	expect(nodes.find((n: any) => n.name === "a:graphic").elements[1]).toEqual(
		graphic.elements[1],
	);
	expect(nodes.find((n: any) => n.name === "wp:extLst")).toEqual(extension);
	expect(graphic.elements[0].elements?.[0].attributes.cx).toBe("1");
	const inline = syncImageDrawing(
		{ ...current, ...saved },
		{ isAnchor: false, wrap: { type: "Inline" } },
	);
	expect(inline.originalAttributes.behindDoc).toBeUndefined();
	expect(inline.drawingChildOrder).not.toContain("wp:positionH");
	expect(inline.drawingChildOrder).not.toContain("wp:wrapNone");
});
