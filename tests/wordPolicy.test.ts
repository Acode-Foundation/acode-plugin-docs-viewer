// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { wordReadOnlyReason } from "../src/engines/wordPolicy";

async function document(content = "", parts: Record<string, string> = {}) {
	const zip = new JSZip();
	zip.file(
		"word/document.xml",
		`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r>${content}<w:t>Keep this text</w:t></w:r></w:p></w:body></w:document>`,
	);
	for (const [name, value] of Object.entries(parts)) zip.file(name, value);
	return zip.generateAsync({ type: "arraybuffer" });
}
describe("direct Word admission", () => {
	it("admits basic paragraph formatting", async () => {
		expect(
			await wordReadOnlyReason(
				await document(
					'<w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>',
				),
			),
		).toBeUndefined();
	});
	it.each([
		['<w:rPr><w:sz w:val="46"/><w:szCs w:val="38"/></w:rPr>', {}],
		['<w:fldChar w:fldCharType="begin"/>', {}],
		["<w:sdt/>", {}],
		[
			"",
			{
				"word/comments.xml": "<comments><comment>Keep me</comment></comments>",
			},
		],
		["", { "word/embeddings/oleObject1.bin": "embedded" }],
		[
			"",
			{
				"word/_rels/document.xml.rels":
					'<Relationships><Relationship TargetMode="External" Target="https://example.invalid/image.png"/></Relationships>',
			},
		],
		[
			"",
			{
				"word/settings.xml":
					'<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:documentProtection w:enforcement="1"/></w:settings>',
			},
		],
	] as [string, Record<string, string>][])(
		"keeps unverified or protected content read-only",
		async (xml, parts) => {
			expect(await wordReadOnlyReason(await document(xml, parts))).toBeTruthy();
		},
	);
});

it("validates referenced headers and keeps fields or missing parts read-only", async () => {
	const rels =
		'<Relationships><Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/></Relationships>';
	const reference =
		'<w:headerReference xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdHeader" w:type="default"/>';
	for (const [content, allowed] of [
		["<w:r><w:t>Header</w:t></w:r>", true],
		["<w:r><w:fldChar/></w:r>", false],
		[null, false],
	] as const) {
		const parts: Record<string, string> = {
			"word/_rels/document.xml.rels": rels,
		};
		if (content !== null)
			parts["word/header1.xml"] =
				`<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p>${content}</w:p></w:hdr>`;
		expect(!(await wordReadOnlyReason(await document(reference, parts)))).toBe(
			allowed,
		);
	}
});
