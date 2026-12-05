// @vitest-environment jsdom
import { formulaBar } from "../src/engines/runtime/formulaBar";
import { slideHistory } from "../src/engines/runtime/slideHistory";
import { readChart } from "../src/office/charts";
import { formatSheetRange } from "../src/engines/runtime/sheetFormatting";

it("formats a mixed cell range in one command while retaining detached formula, text and comment data for history", () => {
	const cells = [
		[
			{ f: "=A2*2", v: 24, s: "existing-style", custom: { excelNote: "Keep" } },
			{ v: "0012", t: 1 },
			null,
		],
	];
	const setValues = vi.fn();
	formatSheetRange({ getCellDatas: () => cells, setValues }, { it: 1 });
	expect(setValues).toHaveBeenCalledTimes(1);
	const formatted = setValues.mock.calls[0][0];
	expect(formatted).toEqual([
		[
			{ f: "=A2*2", v: 24, s: { it: 1 }, custom: { excelNote: "Keep" } },
			{ v: "0012", t: 1, s: { it: 1 } },
			{ s: { it: 1 } },
		],
	]);
	formatted[0][0].custom.excelNote = "Changed by engine";
	formatted[0][0].s.it = 0;
	expect(cells[0][0]?.custom?.excelNote).toBe("Keep");
	expect(cells[0][0]?.s).toBe("existing-style");
	expect(formatted[0][1].s.it).toBe(1);
});

it("commits formula drafts to their captured cell, cancels cleanly and blocks unfinished composition", () => {
	document.body.innerHTML = '<div id="editor"></div>';
	const first = vi.fn(),
		second = vi.fn(),
		dirty = vi.fn();
	let target = { address: "A1", text: "=B1*2", commit: first };
	const bar = formulaBar({ read: () => target, canEdit: () => true, dirty });
	const field = document.querySelector("input")!;
	field.focus();
	field.value = "=B1*3";
	field.dispatchEvent(new Event("input"));
	target = { address: "C2", text: "42", commit: second };
	bar.refresh();
	bar.commit();
	expect(first).toHaveBeenCalledExactlyOnceWith("=B1*3");
	expect(second).not.toHaveBeenCalled();
	expect(field.value).toBe("42");
	expect(dirty).toHaveBeenLastCalledWith(false);
	field.blur();
	field.focus();
	field.value = "discard";
	field.dispatchEvent(new Event("input"));
	field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
	expect(field.value).toBe("42");
	expect(second).not.toHaveBeenCalled();
	field.focus();
	field.value = "漢字";
	field.dispatchEvent(new Event("compositionstart"));
	field.dispatchEvent(new Event("input"));
	expect(() => bar.commit()).toThrow(/composing/);
	expect(second).not.toHaveBeenCalled();
	field.dispatchEvent(new Event("compositionend"));
	bar.commit();
	expect(second).toHaveBeenCalledExactlyOnceWith("漢字");
	bar.dispose();
	expect(document.querySelector(".docs-formula-bar")).toBeNull();
});
it("keeps structural changes in one undo step without copying unchanged slides or merging formatting into typing", () => {
	const original: { slides: { id: string; text?: string }[]; bold?: boolean } =
		{ slides: [{ id: "one" }, { id: "two" }] };
	const history = slideHistory(original);
	const typed = { slides: [{ id: "one", text: "A" }, original.slides[1]] };
	history.change(typed, "typing");
	const continued = { slides: [{ id: "one", text: "AB" }, original.slides[1]] };
	history.change(continued, "typing");
	history.change({ slides: [continued.slides[1], continued.slides[0]] });
	expect(history.undo()).toBe(true);
	expect(history.value).toBe(continued);
	expect(history.value.slides[1]).toBe(original.slides[1]);
	expect(history.undo()).toBe(true);
	expect(history.value).toBe(original);
	expect(history.redo()).toBe(true);
	expect(history.value).toBe(continued);
	history.change({ ...continued, bold: true });
	expect(history.canRedo).toBe(false);
	history.undo();
	expect(history.value).toBe(continued);
});
it("maps scatter axes by identity, including negative ranges and distinct number formats", () => {
	const xml = new DOMParser().parseFromString(
		`<chartSpace><chart><plotArea><scatterChart><axId val="20"/><axId val="10"/><ser><xVal><numLit><pt idx="0"><v>-2</v></pt></numLit></xVal><yVal><numLit><pt idx="0"><v>0.5</v></pt></numLit></yVal></ser></scatterChart><valAx><axId val="10"/><scaling><min val="-1"/><max val="1"/></scaling><numFmt formatCode="0%"/></valAx><valAx><axId val="20"/><scaling><min val="-10"/><max val="10"/></scaling><numFmt formatCode="$0.0"/></valAx></plotArea></chart></chartSpace>`,
		"text/xml",
	);
	const model = readChart(xml);
	expect(model.xAxis).toMatchObject({ min: -10, max: 10, format: "$0.0" });
	expect(model.axis).toMatchObject({ min: -1, max: 1, format: "0%" });
	expect(model.series[0].values).toEqual([[-2, 0.5]]);
});

it("rejects pending conversions on close or a crashed worker and never queues work afterward", async () => {
	const { conversionWorker } =
		await import("../src/engines/runtime/conversion");
	let instance: {
		onerror?: (event: { message: string }) => void;
		terminate: ReturnType<typeof vi.fn>;
	};
	class Worker {
		onerror?: (event: { message: string }) => void;
		onmessage?: unknown;
		postMessage = vi.fn();
		terminate = vi.fn();
		constructor() {
			instance = this;
		}
	}
	vi.stubGlobal("Worker", Worker);
	try {
		const session = conversionWorker("local.js");
		const pending = session.call("open", {});
		const closed = expect(pending).rejects.toThrow(/closed/);
		session.dispose();
		session.dispose();
		await closed;
		expect(instance!.terminate).toHaveBeenCalledOnce();
		await expect(session.call("save", {})).rejects.toThrow(/closed/);
		const failed = conversionWorker("local.js");
		const work = failed.call("open", {});
		const rejection = expect(work).rejects.toThrow("Crash");
		instance!.onerror!({ message: "Crash" });
		await rejection;
		await expect(failed.call("save", {})).rejects.toThrow(/closed/);
		expect(instance!.terminate).toHaveBeenCalledOnce();
	} finally {
		vi.unstubAllGlobals();
	}
});
