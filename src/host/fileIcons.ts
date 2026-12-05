import pdf from "@tabler/icons/outline/file-type-pdf.svg?raw";
import sheet from "@tabler/icons/outline/file-spreadsheet.svg?raw";
import word from "@tabler/icons/outline/file-text.svg?raw";
import slide from "@tabler/icons/outline/presentation.svg?raw";

const kinds = {
	word: {
		extensions: ["doc", "docx", "dotx", "odt", "rtf"],
		color: "#5798ef",
		svg: word,
	},
	sheet: {
		extensions: ["xls", "xlsx", "ods", "csv", "tsv"],
		color: "#32a56c",
		svg: sheet,
	},
	slide: {
		extensions: ["ppt", "pptx", "ppsx", "potx", "odp"],
		color: "#e58a45",
		svg: slide,
	},
	pdf: { extensions: ["pdf"], color: "#e35c63", svg: pdf },
};

export function documentIcon(name: string) {
	const extension = name.split(".").pop()?.toLowerCase() || "";
	const kind = Object.entries(kinds).find(([, value]) =>
		value.extensions.includes(extension),
	)?.[0];
	return kind ? `acode-docs-${kind}-icon` : "file file_type_default";
}

/** One mapping for tabs, file-browser rows and recycled sidebar entries. */
export function installDocumentIcons() {
	const style = document.createElement("style");
	style.dataset.acodeDocsIcons = "";
	style.textContent = Object.entries(kinds)
		.map(([kind, { extensions, color, svg }]) => {
			const selectors = [
				`.acode-docs-${kind}-icon`,
				...extensions.flatMap((extension) => [
					`.file.file_type_${extension}`,
					`#file-browser [data-type="file"][data-name$=".${extension}" i] > span:first-child`,
					`.file-tree [data-type="file"][data-name$=".${extension}" i] > span:first-child`,
				]),
			];
			const asset = encodeURIComponent(
				svg.replace('stroke="currentColor"', `stroke="${color}"`),
			);
			return `${selectors.map((selector) => `${selector}::before`).join(",")} {content:""!important;display:inline-block;width:var(--file-icon-size,20px);height:var(--file-icon-size,22px);background:center/contain no-repeat url("data:image/svg+xml,${asset}")!important;vertical-align:middle;}`;
		})
		.join("\n");
	document.head.append(style);
	return () => style.remove();
}
