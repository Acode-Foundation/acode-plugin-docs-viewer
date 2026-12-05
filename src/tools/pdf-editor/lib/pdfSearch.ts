export interface PdfSearchPage {
	pageId: string;
	text: string;
}

export interface PdfSearchResult {
	end: number;
	pageId: string;
	start: number;
}

export function createSearchText(
	items: Array<{ str?: string; hasEOL?: boolean }>,
) {
	return items
		.map((item) => `${item.str ?? ""}${item.hasEOL ? "\n" : " "}`)
		.join("")
		.trim();
}

export function findPdfText(pages: PdfSearchPage[], query: string) {
	const normalizedQuery = query.trim().toLocaleLowerCase();
	if (!normalizedQuery) return [];
	const results: PdfSearchResult[] = [];
	for (const page of pages) {
		const text = page.text.toLocaleLowerCase();
		let start = text.indexOf(normalizedQuery);
		while (start >= 0) {
			results.push({
				pageId: page.pageId,
				start,
				end: start + normalizedQuery.length,
			});
			start = text.indexOf(normalizedQuery, start + normalizedQuery.length);
		}
	}
	return results;
}
