import {
	compatibilityMessage,
	directEditingSupported,
} from "../src/host/compatibility";

it("explains missing browser capabilities and keeps Office available below the PDF floor", () => {
	const environment = (version: number) =>
		({
			Element: { prototype: { attachShadow() {} } },
			Promise,
			Uint8Array,
			FileReader: class {},
			Worker: class {},
			TextDecoder,
			AbortController,
			DOMMatrix: class {},
			Path2D: class {},
			navigator: { userAgent: `Chrome/${version}.0.0.0` },
		}) as unknown as typeof globalThis;
	expect(compatibilityMessage("base", environment(84))).toMatch(/WebView.*85/);
	expect(compatibilityMessage("base", environment(85))).toBeUndefined();
	expect(compatibilityMessage("pdf", environment(117))).toMatch(
		/Office documents can still be opened/,
	);
	expect(compatibilityMessage("pdf", environment(118))).toBeUndefined();
	const missing = environment(130);
	delete (missing.Element.prototype as Partial<Element>).attachShadow;
	expect(compatibilityMessage("base", missing)).toMatch(/Shadow DOM/);
});

it("sends WebViews older than 118 straight to the slide preview", () => {
	const at = (version: number) =>
		({
			navigator: { userAgent: `Chrome/${version}.0.0.0` },
		}) as unknown as typeof globalThis;
	expect(directEditingSupported(at(117))).toBe(false);
	expect(directEditingSupported(at(118))).toBe(true);
	expect(
		directEditingSupported({
			navigator: { userAgent: "Safari" },
		} as unknown as typeof globalThis),
	).toBe(true);
});
