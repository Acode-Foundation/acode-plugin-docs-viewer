import DOMPurify from "dompurify";
export function safeHtml(html: string) {
	const clean = DOMPurify.sanitize(html, {
		USE_PROFILES: { html: true },
		FORBID_TAGS: [
			"style",
			"iframe",
			"object",
			"embed",
			"video",
			"audio",
			"form",
			"input",
			"button",
			"link",
			"meta",
		],
		FORBID_ATTR: ["srcset", "href", "id"],
	});
	const template = document.createElement("template");
	template.innerHTML = clean;
	for (const element of template.content.querySelectorAll<HTMLElement>("*")) {
		const src = element.getAttribute("src");
		if (src && !/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src))
			element.removeAttribute("src");
		if (element.hasAttribute("style") && !element.style.cssText)
			element.removeAttribute("style");
		if (element.style.cssText) {
			for (const name of Array.from(element.style)) {
				if (
					![
						"font-size",
						"font-family",
						"font-weight",
						"font-style",
						"text-decoration",
						"text-decoration-line",
						"color",
						"background-color",
						"text-align",
						// Engines that expand the shorthand report these longhands instead.
						"text-align-all",
						"text-align-last",
						"vertical-align",
						"line-height",
						"margin-left",
						"margin-right",
						"margin-top",
						"margin-bottom",
						"padding-left",
						"padding-right",
						"padding-top",
						"padding-bottom",
						"white-space",
					].includes(name) ||
					/url\s*\(|var\s*\(|expression|@import/i.test(
						element.style.getPropertyValue(name),
					)
				)
					element.style.removeProperty(name);
			}
			if (element.style.fontFamily) {
				const seen = new Set<string>();
				element.style.fontFamily = [
					...element.style.fontFamily.split(","),
					"Arial",
					"sans-serif",
				]
					.map((name) => name.trim())
					.filter((name) => {
						const key = name.replace(/["']/g, "").toLowerCase();
						if (seen.has(key)) return false;
						seen.add(key);
						return true;
					})
					.join(", ");
			}
		}
	}
	return template.innerHTML;
}
