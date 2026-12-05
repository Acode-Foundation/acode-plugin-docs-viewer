import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

export const ARCHIVE_NAME = "acode-plugin-docs.zip";
const projectRoot = fileURLToPath(new URL("../", import.meta.url));

export async function packPlugin(root = projectRoot) {
	// The host loads these names directly, even when all plugin chunks are lazy.
	await Promise.all(
		["main.js", "styles.css"].map((name) =>
			fs.access(path.join(root, "dist", name)),
		),
	);
	const zip = new JSZip();
	async function add(dir, prefix = "") {
		for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
			const file = path.join(dir, entry.name),
				name = prefix + entry.name;
			if (entry.isDirectory()) await add(file, name + "/");
			else if (
				![
					"demo.js",
					"demo.js.map",
					"demo.js.LICENSE.txt",
					"index.html",
				].includes(entry.name)
			)
				zip.file(name, await fs.readFile(file));
		}
	}
	for (const name of [
		"readme.md",
		"icon.png",
		"icon.svg",
		"THIRD_PARTY_NOTICES.md",
	])
		zip.file(name, await fs.readFile(path.join(root, name)));
	// The changelog is optional; without it the manifest must not point at it.
	const manifest = JSON.parse(
		await fs.readFile(path.join(root, "plugin.json"), "utf8"),
	);
	const changelog = manifest.changelogs || "changelogs.md";
	try {
		zip.file(changelog, await fs.readFile(path.join(root, changelog)));
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
		delete manifest.changelogs;
	}
	zip.file("plugin.json", JSON.stringify(manifest, null, "\t") + "\n");
	await add(path.join(root, "dist"), "dist/");
	const temporary = path.join(root, `${ARCHIVE_NAME}.${process.pid}.tmp`);
	try {
		await fs.writeFile(
			temporary,
			await zip.generateAsync({
				type: "nodebuffer",
				compression: "DEFLATE",
				compressionOptions: { level: 9 },
			}),
		);
		// Downloads see either the previous complete build or the new complete build.
		await fs.rename(temporary, path.join(root, ARCHIVE_NAME));
	} finally {
		await fs.rm(temporary, { force: true });
	}
	console.log(`Created ${ARCHIVE_NAME}`);
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
	await packPlugin();
