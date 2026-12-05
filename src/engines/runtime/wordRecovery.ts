import { toRaw } from "vue";
import type { WordEditor } from "./wordSurface";
import { wordContent } from "./wordContent";
import { durableSnapshots } from "../../recovery/durable";

// Pinned SuperDoc converter data; editor instances, caches and DOM are deliberately excluded.
const parts = [
	"addedMedia",
	"bodySectPr",
	"comments",
	"commentThreadingProfile",
	"convertedXml",
	"declaration",
	"documentAttributes",
	"footerIds",
	"footers",
	"headerIds",
	"headers",
	"footnotes",
	"endnotes",
	"footnoteProperties",
	"headerFooterModified",
	"linkedStyles",
	"numbering",
	"pageStyles",
	"savedTagsToRestore",
	"themeColors",
	"translatedLinkedStyles",
	"translatedNumbering",
] as const;
export interface WordRecovery {
	engine: "superdoc-1.46.3";
	doc: ReturnType<WordEditor["getJSON"]>;
	parts: Record<string, unknown>;
	media: Record<string, unknown>;
	mediaFiles: Record<string, unknown>;
	saved: ReturnType<typeof wordContent>;
	view: { zoom: number; left: number; top: number };
}
export function wordCheckpoint() {
	const durable = durableSnapshots();
	let cached:
		| {
				revision: number;
				saved: WordRecovery["saved"];
				value: Promise<WordRecovery>;
		  }
		| undefined;
	return async (
		body: WordEditor,
		saved: WordRecovery["saved"],
		view: WordRecovery["view"],
		revision: number,
	): Promise<WordRecovery> => {
		if (cached?.revision === revision && cached.saved === saved)
			return { ...(await cached.value), view };
		const data = structuredClone({
			engine: "superdoc-1.46.3",
			doc: body.getJSON(),
			parts: Object.fromEntries(
				parts.map((key) => [key, toRaw(body.converter[key])]),
			),
			media: toRaw(
				(body.storage.image as { media: Record<string, unknown> }).media,
			),
			mediaFiles: toRaw(body.options.mediaFiles || {}),
			saved,
			view,
		});
		const value = durable(data) as Promise<WordRecovery>;
		cached = { revision, saved, value };
		value.catch(() => {
			if (cached?.value === value) cached = undefined;
		});
		return value;
	};
}
export function restoreWordCheckpoint(body: WordEditor, saved: WordRecovery) {
	if (saved.engine !== "superdoc-1.46.3")
		throw Error(
			"This Word draft requires its original engine version. Your recovery data has been kept.",
		);
	Object.assign(body.converter, saved.parts);
	body.setOptions({ mediaFiles: saved.mediaFiles });
	Object.assign(
		(body.storage.image as { media: Record<string, unknown> }).media,
		saved.media,
	);
	const node = body.schema.nodeFromJSON(saved.doc);
	node.check();
	const tr = body.state.tr
		.replaceWith(0, body.state.doc.content.size, node.content)
		.setMeta("addToHistory", false);
	for (const [key, value] of Object.entries(node.attrs))
		tr.setDocAttribute(key, value);
	body.view!.dispatch(tr);
}
