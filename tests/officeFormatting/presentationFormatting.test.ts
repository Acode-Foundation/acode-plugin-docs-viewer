// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import {
	readPresentation,
	savePresentation,
} from "../../src/office/presentationModel";
import { parseXml } from "../../src/office/archive";
import { descendants, first } from "../../src/office/ooxml";

test("exports common slide text formatting and restores it on reopen", async () => {
	const source = await readPresentation(
		new Uint8Array(readFileSync("tests/fixtures/blank/blank.pptx")).buffer,
	);
	const model = {
		...source.model,
		slides: source.model.slides.map((slide, index) =>
			index
				? slide
				: {
						...slide,
						objects: [
							{
								id: "new-text",
								kind: "text" as const,
								left: 20,
								top: 20,
								width: 400,
								height: 100,
								rotate: 0,
								html: '<p style="text-align:center"><span style="font-family:Georgia;font-size:28pt;font-weight:bold;font-style:italic;text-decoration-line:line-through;color:#123456;background-color:#fde047"><span style="text-decoration-line:underline">Formatted text</span></span></p>',
							},
						],
					},
		),
	};
	const bytes = await savePresentation(source, model);
	const zip = await JSZip.loadAsync(bytes),
		xml = parseXml(await zip.file("ppt/slides/slide1.xml")!.async("string"));
	const run = descendants(xml, "rPr").find(
		(node) => first(node.parentElement!, "t")?.textContent === "Formatted text",
	)!;
	expect(run.getAttribute("b")).toBe("1");
	expect(run.getAttribute("i")).toBe("1");
	expect(run.getAttribute("u")).toBe("sng");
	expect(run.getAttribute("strike")).toBe("sngStrike");
	expect(run.getAttribute("sz")).toBe("2800");
	expect(first(run, "latin")?.getAttribute("typeface")).toBe("Georgia");
	expect(
		first(first(run, "solidFill"), "srgbClr")
			?.getAttribute("val")
			?.toLowerCase(),
	).toBe("123456");
	expect(
		first(first(run, "highlight"), "srgbClr")
			?.getAttribute("val")
			?.toLowerCase(),
	).toBe("fde047");
	expect(first(xml, "pPr")?.getAttribute("algn")).toBe("ctr");
	const reopened = await readPresentation(bytes);
	const html = reopened.model.slides[0].objects.find((object) =>
		object.html?.includes("Formatted"),
	)?.html;
	expect(String(html)).toContain("Georgia");
	expect(html).toContain("line-through");
	expect(html).toContain("underline");
	expect(html).toContain("background-color: rgb(253, 224, 71)");
	const plainModel = {
		...reopened.model,
		slides: reopened.model.slides.map((slide) => ({
			...slide,
			objects: slide.objects.map((object) => ({
				...object,
				html: "<p>Plain text</p>",
			})),
		})),
	};
	const plainZip = await JSZip.loadAsync(
		await savePresentation(reopened, plainModel),
	);
	const plainXml = parseXml(
		await plainZip.file("ppt/slides/slide1.xml")!.async("string"),
	);
	const plainRun = descendants(plainXml, "rPr").find(
		(node) => first(node.parentElement!, "t")?.textContent === "Plain text",
	)!;
	expect(plainRun.getAttribute("b")).toBe("0");
	expect(plainRun.getAttribute("i")).toBe("0");
	expect(plainRun.getAttribute("u")).toBe("none");
	expect(plainRun.getAttribute("strike")).toBe("noStrike");
});
