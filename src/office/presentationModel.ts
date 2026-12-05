import applySlideTextDecorations, {
	mergeSlideTextDecorations,
} from "./formatting/slideTextDecorations";
import restoreSlideHighlights from "./formatting/slideHighlights";
import type { Element as ParsedElement, Slide } from "pptxtojson";
import { openArchive, archiveBytes, serializeXml, parseXml } from "./archive";
import { readSlideDeck, type SlideDeck } from "./slideDeck";
import {
	children,
	descendants,
	first,
	xmlPart,
	relationships,
	slideParts,
	element,
	writePart,
	relsPath,
	NS,
} from "./ooxml";
import { safeHtml } from "./sanitize";

export interface SlideObject {
	id: string;
	sourceId?: string;
	sourceIndex?: number;
	kind: "text" | "shape" | "image" | "locked";
	left: number;
	top: number;
	width: number;
	height: number;
	rotate: number;
	defaultFontSize?: number;
	html?: string;
	src?: string;
	shape?: "rect" | "ellipse" | "roundRect";
	fill?: string;
}
export interface EditableSlide {
	id: string;
	sourcePart?: string;
	objects: SlideObject[];
	notes: string;
	notesEditable: boolean;
	notesPart?: string;
	scene: Slide;
}
export interface PresentationModel {
	size: { width: number; height: number };
	slides: EditableSlide[];
}
export interface PresentationSource {
	bytes: ArrayBuffer;
	model: PresentationModel;
	readOnlyReason?: string;
}
const EMU = 12700;
export const newSlideId = () => crypto.randomUUID();
const safeKinds = new Set(["rect", "ellipse", "roundRect"]);
function editableObject(
	node: Element,
	parsed: ParsedElement,
): SlideObject["kind"] {
	if (
		["grpSp", "graphicFrame", "cxnSp", "AlternateContent"].includes(
			node.localName,
		)
	)
		return "locked";
	if (
		descendants(node, "extLst").length ||
		[
			"fld",
			"hlinkClick",
			"hlinkMouseOver",
			"effectLst",
			"effectDag",
			"custGeom",
			"buBlip",
			"anim",
			"scene3d",
			"sp3d",
		].some((name) => descendants(node, name).length)
	)
		return "locked";
	if (
		descendants(node, "spLocks").some((n) =>
			Array.from(n.attributes).some((attr) => attr.value === "1"),
		)
	)
		return "locked";
	if (node.localName === "pic")
		return parsed.type === "image" &&
			!descendants(node, "srcRect").length &&
			!descendants(node, "duotone").length
			? "image"
			: "locked";
	if (
		node.localName !== "sp" ||
		(parsed.type !== "shape" && parsed.type !== "text")
	)
		return "locked";
	const geometry = first(node, "prstGeom")?.getAttribute("prst");
	if (geometry && !safeKinds.has(geometry)) return "locked";
	if (
		first(node, "bodyPr")?.getAttribute("vert") &&
		first(node, "bodyPr")?.getAttribute("vert") !== "horz"
	)
		return "locked";
	return parsed.type === "text" || descendants(node, "t").length
		? "text"
		: "shape";
}
export async function readPresentation(
	bytes: ArrayBuffer,
): Promise<PresentationSource> {
	const zip = await openArchive(bytes),
		deck = await readSlideDeck(bytes),
		parts = await slideParts(zip);
	let readOnlyReason: string | undefined;
	if (
		Object.keys(zip.files).some((name) =>
			/^_xmlsignatures\/|vbaProject|activeX/i.test(name),
		)
	)
		readOnlyReason = "Signed or scripted presentations are read-only.";
	const presentation = await xmlPart(zip, "ppt/presentation.xml");
	if (presentation && descendants(presentation, "modifyVerifier").length)
		readOnlyReason = "This presentation restricts editing.";
	const slides: EditableSlide[] = [];
	for (let i = 0; i < parts.length; i++) {
		const part = parts[i],
			xml = (await xmlPart(zip, part))!,
			scene = deck.slides[i];
		if (!scene) throw Error("The slide structure could not be mapped.");
		const sourceNodes = children(first(xml, "spTree")).filter(
			(node) => !["nvGrpSpPr", "grpSpPr", "extLst"].includes(node.localName),
		);
		const parsed = [...scene.elements].sort((a, b) => a.order - b.order);
		const mapped = sourceNodes.length === parsed.length;
		const objects = parsed.map((item, index): SlideObject => {
			const node = sourceNodes[index],
				id = mapped ? first(node, "cNvPr")?.getAttribute("id") : undefined;
			let kind = mapped && id ? editableObject(node, item) : "locked";
			if (
				"name" in item &&
				item.name &&
				item.name !== first(node, "cNvPr")?.getAttribute("name")
			)
				kind = "locked";
			return {
				id: id ? `${part}#${id}` : newSlideId(),
				sourceId: id || undefined,
				sourceIndex: index,
				kind,
				left: item.left,
				top: item.top,
				width: item.width,
				height: item.height,
				rotate: "rotate" in item ? item.rotate || 0 : 0,
				defaultFontSize:
					Number(first(node, "rPr")?.getAttribute("sz") || 2400) / 100,
				html:
					"content" in item
						? safeHtml(
								restoreSlideHighlights(
									mergeSlideTextDecorations(item.content),
									node,
								),
							)
						: undefined,
				src: item.type === "image" ? item.base64 : undefined,
				shape:
					item.type === "shape" && safeKinds.has(item.shapType)
						? (item.shapType as SlideObject["shape"])
						: undefined,
				fill:
					"fill" in item && item.fill?.type === "color"
						? item.fill.value
						: undefined,
			};
		});
		const rels = await relationships(zip, part),
			notesRel = [...rels.values()].find(
				(rel) => rel.type.endsWith("/notesSlide") && !rel.external,
			);
		const notesXml = notesRel ? await xmlPart(zip, notesRel.path) : undefined;
		const bodies = notesXml
			? descendants(notesXml, "sp").filter(
					(sp) => first(sp, "ph")?.getAttribute("type") === "body",
				)
			: [];
		const notesEditable =
			!notesXml ||
			(bodies.length === 1 &&
				!["fld", "hlinkClick", "extLst", "buBlip"].some(
					(tag) => descendants(bodies[0], tag).length,
				));
		slides.push({
			id: part,
			sourcePart: part,
			objects,
			notes: safeHtml(scene.note || ""),
			notesEditable,
			notesPart: notesRel?.path,
			scene,
		});
	}
	return { bytes, model: { size: deck.size, slides }, readOnlyReason };
}
const sceneCache = new WeakMap<EditableSlide, Slide>();
export function presentationDeck(model: PresentationModel): SlideDeck {
	return {
		size: model.size,
		slides: model.slides.map((slide) => {
			const cached = sceneCache.get(slide);
			if (cached) return cached;
			const originals = [...slide.scene.elements].sort(
				(a, b) => a.order - b.order,
			);
			const rendered: Slide = {
				...slide.scene,
				note: slide.notes,
				elements: slide.objects.map((object, index) => {
					const original =
						object.sourceIndex == null
							? undefined
							: originals[object.sourceIndex];
					const geometry = {
						left: object.left,
						top: object.top,
						width: object.width,
						height: object.height,
						rotate: object.rotate,
						order: index,
					};
					if (object.kind === "locked" && original)
						return { ...original, order: index };
					if (object.kind === "image")
						return {
							...original,
							type: "image",
							...geometry,
							base64: object.src || "",
						} as ParsedElement;
					return {
						...original,
						type: object.kind === "shape" || object.shape ? "shape" : "text",
						...geometry,
						content: object.html || "",
						shapType: object.shape || "rect",
						fill: object.fill
							? { type: "color", value: object.fill }
							: original && "fill" in original
								? original.fill
								: undefined,
					} as ParsedElement;
				}),
			};
			sceneCache.set(slide, rendered);
			return rendered;
		}),
	};
}
/** Plain paragraphs and supported inline marks only; source paragraph properties remain in place. */
function updateText(xml: Document, body: Element, html: string) {
	const doc = new DOMParser().parseFromString(safeHtml(html), "text/html");
	const blocks = Array.from(doc.body.children);
	if (blocks.some((node) => !["P", "DIV", "UL", "OL"].includes(node.tagName)))
		throw Error("Unsupported slide text structure.");
	const previous = children(body, "p");
	const paragraphs: Element[] = [];
	const addParagraph = (block: Element, index: number, list?: "ul" | "ol") => {
		const p = element(xml, "a", "p"),
			old = previous[index],
			pPr = children(old, "pPr")[0]?.cloneNode(true) as Element | undefined;
		const properties = pPr || element(xml, "a", "pPr");
		const alignment = (block as HTMLElement).style.textAlign;
		if (alignment)
			properties.setAttribute(
				"algn",
				(
					{ left: "l", center: "ctr", right: "r", justify: "just" } as Record<
						string,
						string
					>
				)[alignment] || "l",
			);
		if (list) {
			for (const child of children(properties).filter((n) =>
				/^bu/.test(n.localName),
			))
				child.remove();
			properties.append(
				list === "ul"
					? element(xml, "a", "buChar", { char: "•" })
					: element(xml, "a", "buAutoNum", { type: "arabicPeriod" }),
			);
		}
		p.append(properties);
		const defaultRun = first(old, "rPr") || first(old, "defRPr");
		const visit = (
			node: Node,
			marks: {
				bold?: boolean;
				italic?: boolean;
				size?: number;
				color?: string;
				font?: string;
				underline?: boolean;
				strikethrough?: boolean;
				highlight?: string;
			} = {},
		) => {
			if (node.nodeType === 3) {
				if (!node.textContent) return;
				const run = element(xml, "a", "r"),
					props = defaultRun
						? xml.importNode(defaultRun, true)
						: element(xml, "a", "rPr");
				if (props.localName !== "rPr") {
					const replacement = element(xml, "a", "rPr");
					for (const attr of Array.from(props.attributes))
						replacement.setAttribute(attr.name, attr.value);
					for (const child of Array.from(props.childNodes))
						replacement.append(child.cloneNode(true));
					run.append(replacement);
				} else run.append(props);
				const rPr = run.firstElementChild!;
				if (marks.bold != null) rPr.setAttribute("b", marks.bold ? "1" : "0");
				if (marks.italic != null)
					rPr.setAttribute("i", marks.italic ? "1" : "0");
				if (marks.underline != null)
					rPr.setAttribute("u", marks.underline ? "sng" : "none");
				if (marks.strikethrough != null)
					rPr.setAttribute(
						"strike",
						marks.strikethrough ? "sngStrike" : "noStrike",
					);
				if (marks.highlight) {
					children(rPr, "highlight").forEach((node) => node.remove());
					const highlight = element(xml, "a", "highlight");
					highlight.append(
						element(xml, "a", "srgbClr", { val: marks.highlight }),
					);
					rPr.append(highlight);
				}
				if (marks.size)
					rPr.setAttribute("sz", String(Math.round(marks.size * 100)));
				if (marks.color) {
					children(rPr, "solidFill").forEach((n) => n.remove());
					const fill = element(xml, "a", "solidFill");
					fill.append(element(xml, "a", "srgbClr", { val: marks.color }));
					rPr.append(fill);
				}
				if (marks.font) {
					children(rPr, "latin").forEach((n) => n.remove());
					rPr.append(element(xml, "a", "latin", { typeface: marks.font }));
				}
				const text = element(xml, "a", "t");
				text.setAttributeNS(
					"http://www.w3.org/XML/1998/namespace",
					"xml:space",
					"preserve",
				);
				text.textContent = node.textContent;
				run.append(text);
				p.append(run);
				return;
			}
			if (!(node instanceof HTMLElement)) return;
			if (node.tagName === "BR") {
				p.append(element(xml, "a", "br"));
				return;
			}
			if (
				!["P", "DIV", "SPAN", "STRONG", "B", "EM", "I", "U", "LI"].includes(
					node.tagName,
				)
			)
				throw Error("Unsupported slide text formatting.");
			const next = { ...marks },
				style = node.style;
			if (["B", "STRONG"].includes(node.tagName) || style.fontWeight)
				next.bold =
					["B", "STRONG"].includes(node.tagName) ||
					style.fontWeight === "bold" ||
					Number(style.fontWeight) >= 600;
			if (["I", "EM"].includes(node.tagName) || style.fontStyle)
				next.italic =
					["I", "EM"].includes(node.tagName) || style.fontStyle === "italic";
			applySlideTextDecorations(next, node);
			if (style.fontSize) {
				const n = parseFloat(style.fontSize);
				next.size = n * (style.fontSize.endsWith("px") ? 0.75 : 1);
			}
			if (style.fontFamily)
				next.font = style.fontFamily.split(",")[0].replace(/["']/g, "").trim();
			if (style.color) {
				const rgb = style.color.match(/\d+/g);
				if (/^#[a-f\d]{6}$/i.test(style.color))
					next.color = style.color.slice(1);
				else if (rgb?.length === 3)
					next.color = rgb
						.map((n) => (+n).toString(16).padStart(2, "0"))
						.join("");
			}
			for (const child of Array.from(node.childNodes)) visit(child, next);
		};
		visit(block, {
			bold: false,
			italic: false,
			underline: false,
			strikethrough: false,
		});
		paragraphs.push(p);
	};
	blocks.forEach((block) => {
		if (block.tagName === "UL" || block.tagName === "OL")
			Array.from(block.children).forEach((li) =>
				addParagraph(
					li,
					paragraphs.length,
					block.tagName.toLowerCase() as "ul" | "ol",
				),
			);
		else addParagraph(block, paragraphs.length);
	});
	if (!paragraphs.length) paragraphs.push(element(xml, "a", "p"));
	previous.forEach((p) => p.remove());
	body.append(...paragraphs);
}
function setGeometry(xml: Document, node: Element, object: SlideObject) {
	if (
		![
			object.left,
			object.top,
			object.width,
			object.height,
			object.rotate,
		].every(Number.isFinite) ||
		object.width < 1 ||
		object.height < 1
	)
		throw Error("Invalid slide object geometry.");
	let spPr = children(node, "spPr")[0];
	if (!spPr) {
		spPr = element(xml, "p", "spPr");
		node.append(spPr);
	}
	let xfrm = children(spPr, "xfrm")[0];
	if (!xfrm) {
		xfrm = element(xml, "a", "xfrm");
		spPr.prepend(xfrm);
	}
	xfrm.setAttribute("rot", String(Math.round(object.rotate * 60000)));
	let off = children(xfrm, "off")[0];
	if (!off) {
		off = element(xml, "a", "off");
		xfrm.append(off);
	}
	off.setAttribute("x", String(Math.round(object.left * EMU)));
	off.setAttribute("y", String(Math.round(object.top * EMU)));
	let ext = children(xfrm, "ext")[0];
	if (!ext) {
		ext = element(xml, "a", "ext");
		xfrm.append(ext);
	}
	ext.setAttribute("cx", String(Math.round(object.width * EMU)));
	ext.setAttribute("cy", String(Math.round(object.height * EMU)));
}
const blankSlide = () =>
	parseXml(
		`<p:sld xmlns:p="${NS.p}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
	);
const emptyRels = () => parseXml(`<Relationships xmlns="${NS.rel}"/>`);
function relation(xml: Document, type: string, target: string) {
	const ids = new Set(
		descendants(xml, "Relationship").map((r) => r.getAttribute("Id")),
	);
	let id = 1;
	while (ids.has("rId" + id)) id++;
	const ref = "rId" + id;
	xml.documentElement.append(
		element(xml, "rel", "Relationship", {
			Id: ref,
			Type: NS.r + "/" + type,
			Target: target,
		}),
	);
	return ref;
}
function contentType(xml: Document, path: string, type: string) {
	if (
		!descendants(xml, "Override").some(
			(n) => n.getAttribute("PartName") === "/" + path,
		)
	)
		xml.documentElement.append(
			element(xml, "ct", "Override", {
				PartName: "/" + path,
				ContentType: type,
			}),
		);
}
function appendObject(
	xml: Document,
	tree: Element,
	object: SlideObject,
	id: number,
	mediaId?: string,
) {
	const node = element(xml, "p", object.kind === "image" ? "pic" : "sp");
	const nv = element(xml, "p", object.kind === "image" ? "nvPicPr" : "nvSpPr");
	nv.append(
		element(xml, "p", "cNvPr", { id, name: "Docs " + id }),
		element(xml, "p", object.kind === "image" ? "cNvPicPr" : "cNvSpPr"),
		element(xml, "p", "nvPr"),
	);
	node.append(nv);
	if (object.kind === "image") {
		const fill = element(xml, "p", "blipFill"),
			blip = element(xml, "a", "blip");
		blip.setAttributeNS(NS.r, "r:embed", mediaId!);
		const stretch = element(xml, "a", "stretch");
		stretch.append(element(xml, "a", "fillRect"));
		fill.append(blip, stretch);
		node.append(fill);
	}
	const props = element(xml, "p", "spPr"),
		shape = element(xml, "a", "prstGeom", { prst: object.shape || "rect" });
	shape.append(element(xml, "a", "avLst"));
	props.append(shape);
	if (object.fill) {
		const fill = element(xml, "a", "solidFill");
		fill.append(
			element(xml, "a", "srgbClr", { val: object.fill.replace("#", "") }),
		);
		props.append(fill);
	} else if (object.kind === "text") props.append(element(xml, "a", "noFill"));
	node.append(props);
	if (object.kind !== "image") {
		const body = element(xml, "p", "txBody");
		body.append(element(xml, "a", "bodyPr"), element(xml, "a", "lstStyle"));
		updateText(xml, body, object.html || "<p></p>");
		node.append(body);
	}
	setGeometry(xml, node, object);
	tree.append(node);
	return node;
}
/** Patch a clone of the source package; never rebuild imported decks with PPTist export. */
export async function savePresentation(
	source: PresentationSource,
	model: PresentationModel,
): Promise<ArrayBuffer> {
	if (source.readOnlyReason) throw Error(source.readOnlyReason);
	if (model === source.model) return source.bytes.slice(0);
	if (!model.slides.length || model.slides.length > 500)
		throw Error("A presentation must contain 1–500 slides.");
	if (
		model.size.width !== source.model.size.width ||
		model.size.height !== source.model.size.height
	)
		throw Error("Changing source slide dimensions is not supported.");
	const originalZip = await openArchive(source.bytes),
		zip = await openArchive(source.bytes),
		presentation = (await xmlPart(zip, "ppt/presentation.xml"))!,
		presRels = (await xmlPart(zip, "ppt/_rels/presentation.xml.rels"))!,
		types = (await xmlPart(zip, "[Content_Types].xml"))!;
	const list = first(presentation, "sldIdLst")!;
	const oldSlides = new Map(
		source.model.slides.map((slide) => [slide.id, slide]),
	);
	const slideRefs = children(list).map(
		(node) => node.cloneNode(true) as Element,
	);
	const occupied = new Set(Object.keys(zip.files));
	const nextPart = (folder: string, stem: string, ext = "xml") => {
		let i = 1;
		while (occupied.has(`${folder}/${stem}${i}.${ext}`)) i++;
		const name = `${folder}/${stem}${i}.${ext}`;
		occupied.add(name);
		return name;
	};
	list.replaceChildren();
	let slideId = Math.max(
		255,
		...slideRefs.map((n) => +(n.getAttribute("id") || 0)),
	);
	for (const slide of model.slides) {
		const original = oldSlides.get(slide.sourcePart || slide.id),
			duplicate = slide.id !== slide.sourcePart;
		const part =
			!duplicate && slide.sourcePart
				? slide.sourcePart
				: nextPart("ppt/slides", "slide");
		const xml = slide.sourcePart
			? (await xmlPart(originalZip, slide.sourcePart))!
			: blankSlide();
		let rels = slide.sourcePart
			? await xmlPart(originalZip, relsPath(slide.sourcePart))
			: undefined;
		rels ||= emptyRels();
		if (!slide.sourcePart) {
			const layout = [
				...(
					await relationships(zip, source.model.slides[0].sourcePart!)
				).values(),
			].find((r) => r.type.endsWith("/slideLayout"));
			if (layout)
				relation(
					rels,
					"slideLayout",
					"../slideLayouts/" + layout.path.split("/").pop(),
				);
		}
		const tree = first(xml, "spTree")!;
		const originals = new Map((original?.objects || []).map((o) => [o.id, o]));
		const nodes = new Map(
			children(tree).map((n) => [first(n, "cNvPr")?.getAttribute("id"), n]),
		);
		let objectId = Math.max(1, ...[...nodes.keys()].map((n) => Number(n) || 0));
		const kept = new Set(slide.objects.map((o) => o.sourceId));
		for (const object of original?.objects || []) {
			if (!kept.has(object.sourceId)) {
				if (object.kind === "locked")
					throw Error("Unsupported objects cannot be removed.");
				nodes.get(object.sourceId)?.remove();
			}
		}
		const ordered: Element[] = [];
		for (const object of slide.objects) {
			const previous =
				originals.get(object.id) ||
				original?.objects.find((o) => o.sourceId === object.sourceId);
			let node = object.sourceId ? nodes.get(object.sourceId) : undefined;
			if (previous?.kind === "locked") {
				if (JSON.stringify(object) !== JSON.stringify(previous))
					throw Error("Unsupported objects cannot be changed.");
				if (node) ordered.push(node);
				continue;
			}
			if (node && previous) {
				if (object.fill !== previous.fill && object.fill) {
					const props = children(node, "spPr")[0];
					if (!props) throw Error("This fill cannot be changed.");
					children(props)
						.filter((node) =>
							[
								"solidFill",
								"gradFill",
								"noFill",
								"blipFill",
								"pattFill",
							].includes(node.localName),
						)
						.forEach((node) => node.remove());
					const fill = element(xml, "a", "solidFill");
					fill.append(
						element(xml, "a", "srgbClr", { val: object.fill.replace("#", "") }),
					);
					props.append(fill);
				}
				if (
					["left", "top", "width", "height", "rotate"].some(
						(key) =>
							object[key as keyof SlideObject] !==
							previous[key as keyof SlideObject],
					)
				)
					setGeometry(xml, node, object);
				if (object.html !== previous.html) {
					const body = children(node, "txBody")[0];
					if (!body) throw Error("This object does not support text editing.");
					updateText(xml, body, object.html || "");
				}
			} else {
				let mediaId: string | undefined;
				if (object.kind === "image") {
					const match =
						/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/.exec(
							object.src || "",
						);
					if (!match) throw Error("Use a PNG or JPEG image.");
					const ext = match[1] === "png" ? "png" : "jpeg",
						media = nextPart("ppt/media", "docs", ext);
					zip.file(media, match[2], { base64: true });
					mediaId = relation(
						rels,
						"image",
						"../media/" + media.split("/").pop(),
					);
					contentType(types, media, "image/" + ext);
				}
				node = appendObject(xml, tree, object, ++objectId, mediaId);
			}
			ordered.push(node);
		}
		// Reorder only shape children; retain the nonvisual group and source extension data.
		const trailing = children(tree, "extLst")[0];
		for (const node of ordered) tree.insertBefore(node, trailing || null);
		if (slide.notes !== original?.notes || (duplicate && slide.notesPart)) {
			if (!slide.notesEditable)
				throw Error("These speaker notes contain unsupported content.");
			const notes = slide.notesPart
				? (await xmlPart(originalZip, slide.notesPart))!
				: parseXml(
						`<p:notes xmlns:p="${NS.p}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`,
					);
			const notesPart =
				!duplicate && slide.notesPart
					? slide.notesPart
					: nextPart("ppt/notesSlides", "notesSlide");
			const body = descendants(notes, "sp").find(
				(n) => first(n, "ph")?.getAttribute("type") === "body",
			);
			if (!body) throw Error("The notes body cannot be edited.");
			if (slide.notes !== original?.notes)
				updateText(notes, first(body, "txBody")!, slide.notes);
			const notesRels = slide.notesPart
				? (await xmlPart(originalZip, relsPath(slide.notesPart))) || emptyRels()
				: emptyRels();
			descendants(notesRels, "Relationship")
				.filter((r) => r.getAttribute("Type")?.endsWith("/slide"))
				.forEach((r) => r.remove());
			relation(notesRels, "slide", "../slides/" + part.split("/").pop());
			descendants(rels, "Relationship")
				.filter((r) => r.getAttribute("Type")?.endsWith("/notesSlide"))
				.forEach((r) => r.remove());
			relation(
				rels,
				"notesSlide",
				"../notesSlides/" + notesPart.split("/").pop(),
			);
			writePart(zip, notesPart, notes);
			writePart(zip, relsPath(notesPart), notesRels);
			contentType(
				types,
				notesPart,
				"application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml",
			);
		}
		const originalIndex = source.model.slides.findIndex(
			(s) => s.id === slide.id,
		);
		if (originalIndex >= 0) list.append(slideRefs[originalIndex]);
		else {
			const rid = relation(
					presRels,
					"slide",
					"slides/" + part.split("/").pop(),
				),
				ref = element(presentation, "p", "sldId", { id: ++slideId });
			ref.setAttributeNS(NS.r, "r:id", rid);
			list.append(ref);
		}
		if (
			!original ||
			duplicate ||
			slide.objects !== original.objects ||
			slide.notes !== original.notes
		) {
			writePart(zip, part, xml);
			writePart(zip, relsPath(part), rels);
		}
		contentType(
			types,
			part,
			"application/vnd.openxmlformats-officedocument.presentationml.slide+xml",
		);
	}
	writePart(zip, "ppt/presentation.xml", presentation);
	writePart(zip, "ppt/_rels/presentation.xml.rels", presRels);
	writePart(zip, "[Content_Types].xml", types);
	return archiveBytes(zip);
}
