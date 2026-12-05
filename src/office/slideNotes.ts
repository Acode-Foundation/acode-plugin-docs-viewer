import type JSZip from "jszip";
import { children, first, descendants, relationships, xmlPart } from "./ooxml";
const escaped = (text: string) =>
	text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
/** Notes belong to their body placeholder; slide numbers and footer placeholders are excluded. */
export async function slideNotes(zip: JSZip, part: string) {
	const relation = [...(await relationships(zip, part)).values()].find(
		(ref) => ref.type.endsWith("/notesSlide") && !ref.external,
	);
	const xml = relation ? await xmlPart(zip, relation.path) : undefined;
	if (!xml) return "";
	const bodies = descendants(xml, "sp").filter(
		(shape) => first(shape, "ph")?.getAttribute("type") === "body",
	);
	return bodies
		.map((shape) =>
			children(first(shape, "txBody"), "p")
				.map((p) => {
					const align =
						(
							{ ctr: "center", r: "right", just: "justify" } as Record<
								string,
								string
							>
						)[first(p, "pPr")?.getAttribute("algn") || ""] || "left";
					const runs = children(p)
						.map((run) => {
							if (run.localName === "br") return "<br>";
							if (run.localName !== "r" && run.localName !== "fld") return "";
							const props = first(run, "rPr"),
								size = props?.getAttribute("sz"),
								color = first(props, "srgbClr")?.getAttribute("val"),
								font = first(props, "latin")?.getAttribute("typeface");
							const style = [
								props?.getAttribute("b") === "1" ? "font-weight:bold" : "",
								props?.getAttribute("i") === "1" ? "font-style:italic" : "",
								size ? `font-size:${Number(size) / 100}pt` : "",
								color && /^[\da-f]{6}$/i.test(color) ? `color:#${color}` : "",
								font ? `font-family:${escaped(font)}` : "",
							]
								.filter(Boolean)
								.join(";");
							return `<span style="${style}">${escaped(first(run, "t")?.textContent || "")}</span>`;
						})
						.join("");
					return `<p style="text-align:${align}">${runs}</p>`;
				})
				.join(""),
		)
		.join("");
}
