export const extensions = [
	"pdf",
	"docx",
	"dotx",
	"xlsx",
	"xls",
	"ods",
	"csv",
	"tsv",
	"pptx",
	"ppsx",
	"potx",
	"doc",
	"ppt",
	"odt",
	"odp",
	"rtf",
];
export function compatibilityMessage(
	scope: "base" | "pdf" = "base",
	env: typeof globalThis = globalThis,
): string | undefined {
	const missing =
		!env.Element?.prototype.attachShadow ||
		!env.Promise ||
		!env.Uint8Array ||
		!env.FileReader ||
		!env.Worker ||
		!env.TextDecoder ||
		!env.AbortController;
	const chrome = /(?:Chrome|Chromium)\/(\d+)/.exec(
		env.navigator?.userAgent || "",
	);
	if (missing || (chrome && Number(chrome[1]) < 85))
		return "Docs Workspace needs Android System WebView / Chrome 85 or newer, with Shadow DOM and Web Workers. Update Android System WebView and restart Acode.";
	if (
		scope === "pdf" &&
		(!env.DOMMatrix || !env.Path2D || (chrome && Number(chrome[1]) < 118))
	)
		return "PDF tools need Android System WebView / Chrome 118 or newer. Update Android System WebView and restart Acode. Office documents can still be opened.";
}
/** The iframe editors are compiled for Chrome 118; older WebViews get the preview at once. */
export function directEditingSupported(env: typeof globalThis = globalThis) {
	const chrome = /(?:Chrome|Chromium)\/(\d+)/.exec(
		env.navigator?.userAgent || "",
	);
	return !chrome || Number(chrome[1]) >= 118;
}
export function extension(name: string) {
	return name.split(".").pop()?.toLowerCase() || "";
}
