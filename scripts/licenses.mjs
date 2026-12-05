import fs from "node:fs/promises";
const lock = JSON.parse(await fs.readFile("package-lock.json", "utf8"));
let output =
	"# Third-party notices\n\nDocs Workspace uses the following open-source packages. The application itself includes user-owned FileWand code; no distribution license is granted by this notice.\n\nThe Word runtime is SuperDoc 1.47.2 (AGPL-3.0), copied unchanged from its pinned npm release. Its license and source/build references are also in dist/engines/. The presentation runtime is enabled for supported PPTX files; direct spreadsheet editing remains gated pending Android acceptance. PPTist editing components are AGPL-3.0; Univer is Apache-2.0; ExcelJS is MIT; ECharts is Apache-2.0. Their licenses and pinned source/build references are in dist/engines/.\n";
for (const [folder, entry] of Object.entries(lock.packages)) {
	if (
		!folder ||
		(entry.dev && folder !== "node_modules/@tabler/icons") ||
		entry.link ||
		!/(^|\/)node_modules\//.test(folder)
	)
		continue;
	const names = await fs.readdir(folder).catch(() => []);
	const licenses = names.filter((name) =>
		/^(license|licence|copying|ofl)(\.|$|-)/i.test(name),
	);
	output +=
		"\n## " +
		folder.replace(/^node_modules\//, "") +
		" " +
		entry.version +
		"\n\nLicense: " +
		(entry.license || "See package license") +
		"\n";
	for (const name of licenses) {
		const content = await fs
			.readFile(folder + "/" + name, "utf8")
			.catch(() => null);
		if (content)
			output +=
				"\n### " +
				name +
				"\n\n```text\n" +
				content.replace(/```/g, "'''") +
				"\n```\n";
	}
}
await fs.writeFile("THIRD_PARTY_NOTICES.md", output);
console.log("Updated third-party notices.");
