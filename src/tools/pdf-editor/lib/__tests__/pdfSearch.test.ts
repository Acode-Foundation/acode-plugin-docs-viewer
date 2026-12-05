import { createSearchText, findPdfText } from "../pdfSearch";

test("indexes PDF text and finds case-insensitive repeated matches", () => {
	const text = createSearchText([
		{ str: "FileWand" },
		{ str: "keeps files local", hasEOL: true },
		{ str: "filewand" },
	]);
	const results = findPdfText([{ pageId: "page-1", text }], "FILEWAND");
	expect(results).toHaveLength(2);
	expect(results.every((result) => result.pageId === "page-1")).toBe(true);
});

test("returns no matches for whitespace-only queries", () => {
	expect(findPdfText([{ pageId: "page-1", text: "anything" }], "  ")).toEqual(
		[],
	);
});
