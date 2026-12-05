import { safeHtml } from "./sanitize";
/** The parser's geometry is in points. One canvas CSS pixel represents one source point. */
export function slideTextUnits(
	html: string,
	from: "pt" | "px",
	to: "pt" | "px",
) {
	return safeHtml(html).replace(
		/style="([^"]*)"/g,
		(_, style: string) =>
			`style="${style.replace(new RegExp(`([\\d.]+)${from}\\b`, "g"), `$1${to}`)}"`,
	);
}
