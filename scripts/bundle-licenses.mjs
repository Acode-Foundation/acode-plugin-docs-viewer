import fs from "node:fs/promises";
import path from "node:path";

/** Attribute the actual bundled modules, including runtime dependencies installed as dev dependencies. */
export async function writeBundleLicenses(outdir, name, modules) {
	const packages = new Map();
	for (const module of modules) {
		if (!module.includes("node_modules/") || module.startsWith("\0")) continue;
		let dir = path.dirname(path.resolve(module.split("?")[0]));
		while (dir.includes("node_modules")) {
			if (packages.has(dir)) break;
			try {
				const pkg = JSON.parse(
					await fs.readFile(path.join(dir, "package.json"), "utf8"),
				);
				// A package's internal ESM/CJS directories sometimes contain only {type: ...}.
				if (pkg.name && pkg.version) {
					packages.set(dir, pkg);
					break;
				}
			} catch {}
			const parent = path.dirname(dir);
			if (parent === dir) break;
			dir = parent;
		}
	}
	const notices = [];
	for (const [dir, pkg] of [...packages].sort((a, b) =>
		a[1].name.localeCompare(b[1].name),
	)) {
		const files = (await fs.readdir(dir)).filter((name) =>
			/^(licen[cs]e|copying|notice|ofl)([.-]|$)/i.test(name),
		);
		const texts = await Promise.all(
			files.map((file) =>
				fs.readFile(path.join(dir, file), "utf8").catch(() => ""),
			),
		);
		notices.push(
			`${pkg.name}@${pkg.version}\nLicense: ${pkg.license || "See license text"}\n${texts.join("\n")}`,
		);
	}
	await fs.writeFile(
		path.join(outdir, name + "-THIRD-PARTY.txt"),
		notices.join("\n\n--------------------\n\n"),
	);
}
