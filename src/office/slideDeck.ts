import { parse, type Slide, type Element } from "pptxtojson";
import { openArchive, safePreviewBytes } from "./archive";
import { readSlideCharts } from "./charts";
import type { SlideElementData } from "./SlideScene";
import { descendants, slideParts, xmlPart, writePart } from "./ooxml";
import { slideNotes } from "./slideNotes";
export interface SlideDeck {
	slides: Slide[];
	size: { width: number; height: number };
}
export async function readSlideDeck(bytes: ArrayBuffer): Promise<SlideDeck> {
	const zip = await openArchive(bytes);
	// pptxtojson assumes ../ targets for parts below ppt/. Normalize this private
	// preview archive only; the package-preserving writer reads the original bytes.
	for (const name of Object.keys(zip.files).filter((name) =>
		/^ppt\/(?:slides|slideLayouts|slideMasters|notesSlides)\/_rels\/.*\.rels$/.test(
			name,
		),
	)) {
		const xml = await xmlPart(zip, name);
		if (!xml) continue;
		let changed = false;
		for (const rel of descendants(xml, "Relationship")) {
			const target = rel.getAttribute("Target") || "";
			if (
				rel.getAttribute("TargetMode") !== "External" &&
				target.startsWith("/ppt/")
			) {
				rel.setAttribute("Target", "../" + target.slice(5));
				changed = true;
			}
		}
		if (changed) writePart(zip, name, xml);
	}
	const [deck, charts] = await Promise.all([
		safePreviewBytes(zip).then((clean) =>
			parse(clean, {
				imageMode: "base64",
				videoMode: "none",
				audioMode: "none",
			}),
		),
		readSlideCharts(zip),
	]);
	if (
		!deck.slides.length ||
		deck.slides.length > 500 ||
		!(deck.size.width > 0 && deck.size.height > 0)
	)
		throw Error("Unsupported slide count or dimensions.");
	// pptxtojson 3 returns slides in presentation (sldIdLst) order, matching slideParts.
	const parts = await slideParts(zip);
	if (parts.length !== deck.slides.length)
		throw Error("A slide could not be rendered.");
	await Promise.all(
		parts.map(async (part, index) => {
			deck.slides[index].note = await slideNotes(zip, part);
		}),
	);
	deck.slides.forEach((slide, i) => {
		const chartElements: SlideElementData[] = [];
		const visit = (items: Element[]) =>
			items.forEach((item) => {
				if (item.type === "chart") chartElements.push(item);
				if (item.type === "group" || item.type === "diagram")
					visit(item.elements);
			});
		visit(slide.elements);
		chartElements.sort((a, b) => a.order - b.order);
		chartElements.forEach((item, index) => {
			item.chartModel =
				charts[i]?.length === chartElements.length
					? charts[i][index]
					: {
							series: [],
							axis: {},
							xAxis: {},
							error: "The chart reference could not be resolved.",
						};
		});
	});
	return deck;
}
