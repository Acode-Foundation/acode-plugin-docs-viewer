const MAX_FILE_SIZE = 100 * 1024 * 1024;
const MAX_PAGE_COUNT = 500;
const PDF_HEADER = "%PDF-";

const pdfRules = {
	MAX_FILE_SIZE,
	MAX_PAGE_COUNT,
	createOutputName,
	validateFile,
	validatePageCount,
};

export default pdfRules;

function createOutputName(name: string) {
	const baseName = name.replace(/\.pdf$/i, "").trim() || "document";
	return `${baseName}-edited.pdf`;
}

async function validateFile(file: File) {
	if (!file.size) throw new Error("This PDF is empty.");
	if (file.size > MAX_FILE_SIZE)
		throw new Error("This PDF is over 100 MB. Choose a smaller file.");
	const extensionMatches = file.name.toLowerCase().endsWith(".pdf");
	const typeMatches = file.type === "application/pdf";
	if (!extensionMatches && !typeMatches)
		throw new Error("Choose a PDF document.");
	const header = new TextDecoder("latin1").decode(
		await file.slice(0, 1024).arrayBuffer(),
	);
	if (!header.includes(PDF_HEADER))
		throw new Error("This file does not appear to be a valid PDF.");
}

function validatePageCount(pageCount: number) {
	if (pageCount < 1) throw new Error("This PDF does not contain any pages.");
	if (pageCount > MAX_PAGE_COUNT)
		throw new Error("This PDF has over 500 pages. Choose a smaller document.");
}
