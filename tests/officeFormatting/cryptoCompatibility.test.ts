// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import {
	newSlideId,
	readPresentation,
} from "../../src/office/presentationModel";
import installRandomUUID from "../../src/polyfill/crypto";

const original = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
afterEach(() => {
	if (original) Object.defineProperty(crypto, "randomUUID", original);
	else Reflect.deleteProperty(crypto, "randomUUID");
});

test("opens and creates presentation identities with randomUUID unavailable as on HTTP WebViews", async () => {
	Object.defineProperty(crypto, "randomUUID", {
		configurable: true,
		value: undefined,
	});
	expect(() => newSlideId()).toThrow();
	installRandomUUID();
	const ids = [newSlideId(), newSlideId()];
	expect(ids[0]).not.toBe(ids[1]);
	for (const id of ids)
		expect(id).toMatch(
			/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/,
		);
	const bytes = readFileSync("tests/fixtures/blank/blank.pptx");
	const presentation = await readPresentation(Uint8Array.from(bytes).buffer);
	expect(presentation.model.slides.length).toBeGreaterThan(0);
});
