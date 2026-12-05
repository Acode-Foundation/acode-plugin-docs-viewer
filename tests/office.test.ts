// @vitest-environment jsdom
import JSZip from "jszip";
import { readTextModel, applyTextEdits } from "../src/office/textModel";
import { openArchive, safePreviewBytes } from "../src/office/archive";
import { safeHtml } from "../src/office/sanitize";
const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
async function word() {
	const zip = new JSZip();
	zip.file(
		"word/document.xml",
		`<w:document xmlns:w="${ns}"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Hello &amp; welcome</w:t></w:r><w:r><w:t>unchanged</w:t></w:r></w:p></w:body></w:document>`,
	);
	zip.file("word/media/image.png", new Uint8Array([1, 2, 3, 4]));
	zip.file("word/styles.xml", "<styles>original styles</styles>");
	return zip.generateAsync({ type: "arraybuffer" });
}
it("edits text safely without replacing other runs, images, or styles", async () => {
	const bytes = await word();
	const model = await readTextModel(bytes, "word");
	const run = model.runs[0];
	const saved = await applyTextEdits(model, {
		[run.id]: {
			...run,
			text: "New <text> & spaces ",
			bold: false,
			color: "#ff0000",
		},
	});
	const zip = await openArchive(saved);
	const xml = await zip.file("word/document.xml")!.async("string");
	expect(xml).toContain("New &lt;text&gt; &amp; spaces ");
	expect(xml).toContain("unchanged");
	expect(xml).toContain('w:val="0"');
	expect(xml).toContain('xml:space="preserve"');
	expect(await zip.file("word/media/image.png")!.async("uint8array")).toEqual(
		new Uint8Array([1, 2, 3, 4]),
	);
	expect(await zip.file("word/styles.xml")!.async("string")).toBe(
		"<styles>original styles</styles>",
	);
	expect((await readTextModel(bytes, "word")).runs[0].text).toBe(
		"Hello & welcome",
	);
});
it("honors enforced Word protection and digital signatures", async () => {
	const zip = await openArchive(await word());
	zip.file(
		"word/settings.xml",
		`<w:settings xmlns:w="${ns}"><w:documentProtection w:enforcement="1"/></w:settings>`,
	);
	const model = await readTextModel(
		await zip.generateAsync({ type: "arraybuffer" }),
		"word",
	);
	expect(model.readOnlyReason).toMatch(/restricts editing/);
	await expect(
		applyTextEdits(model, { [model.runs[0].id]: model.runs[0] }),
	).rejects.toThrow(/restricts editing/);
});
it("strips external relationships only from the preview copy", async () => {
	const zip = await openArchive(await word());
	const rel =
		'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Target="https://tracker.test/image" TargetMode="External"/><Relationship Id="r2" Target="media/image.png"/></Relationships>';
	zip.file("word/_rels/document.xml.rels", rel);
	const clean = await openArchive(await safePreviewBytes(zip));
	expect(
		await clean.file("word/_rels/document.xml.rels")!.async("string"),
	).not.toContain("tracker.test");
	expect(await zip.file("word/_rels/document.xml.rels")!.async("string")).toBe(
		rel,
	);
});
it("does not allow document HTML to execute scripts, load URLs, or hide the host", () => {
	const clean = safeHtml(
		'<script>alert(1)</script><img src="https://tracker.test/x" onerror="alert(1)"><p style="position:fixed;inset:0;background:url(https://tracker.test);color:red">Hello</p><a href="javascript:alert(1)">Link</a>',
	);
	expect(clean).not.toMatch(/tracker|onerror|script|href|position|inset/);
	expect(clean).toContain("Hello");
});
it("rejects malformed XML rather than exporting a broken archive", async () => {
	const zip = new JSZip();
	zip.file("word/document.xml", "<broken>");
	await expect(
		readTextModel(await zip.generateAsync({ type: "arraybuffer" }), "word"),
	).rejects.toThrow(/XML/);
});
it("reopens an explicitly disabled bold style as disabled", async () => {
	const model = await readTextModel(await word(), "word");
	const run = model.runs[0];
	const output = await applyTextEdits(model, {
		[run.id]: { ...run, bold: false },
	});
	expect((await readTextModel(output, "word")).runs[0].bold).toBe(false);
});
it("writes anchored Word review comments and required package relationships", async () => {
	const model = await readTextModel(await word(), "word");
	const run = model.runs[0];
	const output = await applyTextEdits(model, {
		[run.id]: { ...run, comment: "Please review & confirm." },
	});
	const zip = await openArchive(output);
	expect(await zip.file("word/comments.xml")!.async("string")).toContain(
		"Please review &amp; confirm.",
	);
	expect(await zip.file("word/document.xml")!.async("string")).toContain(
		"commentRangeStart",
	);
	expect(
		await zip.file("word/_rels/document.xml.rels")!.async("string"),
	).toContain("comments.xml");
	expect(await zip.file("[Content_Types].xml")!.async("string")).toContain(
		"/word/comments.xml",
	);
});

it("reuses original bytes unchanged and only compresses once for an edited package", async () => {
	const bytes = await word(),
		model = await readTextModel(bytes, "word");
	const compress = vi.spyOn(JSZip.prototype, "generateAsync");
	expect(await applyTextEdits(model, {})).toBe(bytes);
	expect(compress).not.toHaveBeenCalled();
	await applyTextEdits(model, {
		[model.runs[0].id]: { ...model.runs[0], text: "Changed" },
	});
	expect(compress).toHaveBeenCalledTimes(1);
	expect((await readTextModel(bytes, "word")).runs[0].text).toBe(
		"Hello & welcome",
	);
});

it("keeps font fallback sanitization idempotent across slide edits", () => {
	const original = safeHtml(
		'<p><span style="font-family: Calibri, Arial, sans-serif">Text</span></p>',
	);
	expect(safeHtml(safeHtml(original))).toBe(original);
});
