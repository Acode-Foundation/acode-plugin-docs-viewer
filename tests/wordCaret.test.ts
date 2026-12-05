// @vitest-environment jsdom
import { installWordCaret } from "../src/engines/runtime/wordCaret";

it("corrects the engine caret from scaled text geometry and ignores line spacing", async () => {
	const viewport = document.createElement("div");
	viewport.innerHTML =
		'<span data-pm-start="1" data-pm-end="5" style="font-size:20px;line-height:60px">test</span><div class="overlay" style="transform:scale(2)"></div>';
	document.body.append(viewport);
	const span = viewport.querySelector("span")!,
		overlay = viewport.querySelector<HTMLElement>(".overlay")!;
	vi.stubGlobal(
		"DOMMatrixReadOnly",
		class {
			a = 2;
		},
	);
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
		measureText: () => ({
			fontBoundingBoxAscent: 16,
			fontBoundingBoxDescent: 4,
		}),
	} as any);
	vi.spyOn(Range.prototype, "setStart");
	Object.defineProperty(Range.prototype, "getBoundingClientRect", {
		configurable: true,
		value: () => ({ left: 140, bottom: 248, height: 48 }),
	});
	vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
		left: 50,
		top: 100,
	} as DOMRect);
	const active = {
		state: { selection: { empty: true, head: 3 } },
		on: vi.fn(),
		off: vi.fn(),
		presentationEditor: {
			overlayElement: overlay,
			getElementAtPos: () => span,
			on: vi.fn(),
			off: vi.fn(),
		},
	};
	const dispose = installWordCaret({ activeEditor: active } as any, viewport);
	const caret = document.createElement("div");
	caret.className = "presentation-editor__selection-caret";
	Object.defineProperty(caret, "offsetParent", { value: overlay });
	caret.style.height = "60px";
	overlay.append(caret);
	await new Promise((r) => setTimeout(r, 0));
	expect(caret.style.height).toBe("20px");
	expect(caret.style.top).toBe("54px");
	expect(caret.style.left).toBe("45px");
	expect(Range.prototype.setStart).toHaveBeenCalledWith(span.firstChild, 2);
	span.style.lineHeight = "120px";
	overlay.append(document.createElement("div"));
	await new Promise((r) => setTimeout(r, 0));
	expect(caret.style.height).toBe("20px");
	expect(caret.style.top).toBe("54px");
	dispose();
	caret.style.height = "77px";
	overlay.append(document.createElement("div"));
	await new Promise((r) => setTimeout(r, 0));
	expect(caret.style.height).toBe("77px");
	expect(active.off).toHaveBeenCalled();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	viewport.remove();
	delete (Range.prototype as any).getBoundingClientRect;
});
