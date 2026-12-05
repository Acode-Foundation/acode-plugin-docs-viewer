import { contentState } from "../src/engines/contentState";
import { slideHistory } from "../src/engines/runtime/slideHistory";
import {
	slideFit,
	revealSlideCaret,
} from "../src/engines/runtime/slideViewport";

it("compares content across undo, manual reversion and branches; acknowledges only the written snapshot", () => {
	const original = { text: "Original", notes: "Keep", geometry: [1, 2, 3] };
	const content = contentState(original),
		history = slideHistory(original);
	const edit = { ...original, text: "Edited" };
	history.change(edit);
	expect(content.isDirty(history.value)).toBe(true);
	content.prepare(1, history.value);
	history.change({ ...edit, notes: "New" });
	content.acknowledge(1);
	expect(content.isDirty(history.value)).toBe(true);
	history.undo();
	expect(content.isDirty(history.value)).toBe(false);
	history.undo();
	expect(content.isDirty(history.value)).toBe(true);
	history.change({ ...original, geometry: [1, 2, 4] });
	expect(content.isDirty(history.value)).toBe(true);
	history.change({ ...edit });
	expect(content.isDirty(history.value)).toBe(false);
	expect(history.change({ ...edit })).toBe(false);
});

it("does not refit for the keyboard, but adapts to orientation and scrolls only the obscured caret", () => {
	const fit = slideFit(960, 540),
		initial = fit(400, 550, false);
	expect(fit(400, 160, false)).toBe(initial);
	expect(fit(400, 160, true)).toBe(initial);
	expect(fit(400, 550, false)).toBe(initial);
	expect(fit(700, 400, false)).toBeGreaterThan(initial);
	expect(fit(0, 0, false)).toBe(fit(700, 400, false));
	const manual = fit(700, 400, false);
	expect(fit(400, 550, false, false)).toBe(manual);
	expect(fit(400, 550, false, true, true)).toBe(initial);
	const stage = {
		scrollTop: 20,
		scrollLeft: 10,
		getBoundingClientRect: () => ({
			top: 10,
			left: 0,
			right: 400,
			bottom: 160,
		}),
	} as HTMLElement;
	revealSlideCaret(stage, { left: 50, right: 60, top: 150, bottom: 170 });
	expect(stage.scrollTop).toBe(42);
	expect(stage.scrollLeft).toBe(10);
	revealSlideCaret(stage, { left: 50, right: 60, top: 50, bottom: 70 });
	expect(stage.scrollTop).toBe(42);
});

it("ignores Word layout revisions while retaining formatting and header changes", async () => {
	const { Schema } = await import("prosemirror-model");
	const { wordContent, sameWordContent } =
		await import("../src/engines/runtime/wordContent");
	const schema = new Schema({
		nodes: {
			doc: { content: "paragraph+" },
			paragraph: {
				content: "text*",
				attrs: { sdBlockRev: { default: 0 }, alignment: { default: "left" } },
			},
			text: {},
		},
	});
	const snapshot = (rev: number, alignment = "left", header = "Original") =>
		wordContent({
			state: {
				doc: schema.node("doc", null, [
					schema.node("paragraph", { sdBlockRev: rev, alignment }, [
						schema.text("Original"),
					]),
				]),
			},
			converter: { headers: { default: header } },
		} as any);
	const original = snapshot(1);
	expect(sameWordContent(original, snapshot(2))).toBe(true);
	expect(sameWordContent(original, snapshot(2, "right"))).toBe(false);
	expect(sameWordContent(original, snapshot(2, "left", "Changed"))).toBe(false);
});

it("compares spreadsheet content across recalculation and equivalent Undo styles", async () => {
	const { sheetContent } = await import("../src/engines/runtime/sheetContent");
	const snapshot = (style: any, result = 2, note = "Keep") =>
		sheetContent({
			styles: { bold: style },
			sheetOrder: ["one"],
			sheets: {
				one: {
					id: "one",
					name: "Sheet",
					rowCount: 100,
					columnCount: 20,
					cellData: {
						0: {
							0: {
								f: "=1+1",
								v: result,
								s: "bold",
								custom: { excelNote: note },
							},
						},
					},
				},
			},
		} as any);
	expect(snapshot({ bl: 1, it: undefined }, 2)).toEqual(snapshot({ bl: 1 }, 3));
	expect(snapshot({ bl: 1 })).not.toEqual(snapshot({ bl: 0 }));
	expect(snapshot({ bl: 1 })).not.toEqual(snapshot({ bl: 1 }, 2, "Edited"));
});
