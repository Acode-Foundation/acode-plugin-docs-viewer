import { writeBundleLicenses } from "./bundle-licenses.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const revision = "e4912589ffdbec389fcc1bf25a85852dfe3040a8";
/** Compile only upstream editing components, with a plugin-owned entry and offline policy. */
export async function buildSlides(outdir) {
	const checkout = path.join(root, ".cache/pptist"),
		source = path.join(root, ".cache/pptist-components");
	try {
		execFileSync("git", ["cat-file", "-e", revision + "^{commit}"], {
			cwd: checkout,
			stdio: "pipe",
		});
	} catch {
		throw Error(
			"Pinned PPTist source is missing. Run node scripts/prepare-pptist.mjs first.",
		);
	}
	await fs.mkdir(source, { recursive: true });
	const archive = execFileSync(
		"git",
		[
			"archive",
			revision,
			"src/utils/prosemirror",
			"src/types/edit.ts",
			"src/views/Editor/Canvas/Operate/ResizeHandler.vue",
			"src/assets/styles/variable.scss",
			"src/assets/styles/mixin.scss",
			"src/assets/styles/prosemirror.scss",
			"LICENSE",
		],
		{ cwd: checkout, maxBuffer: 30 * 1024 * 1024 },
	);
	execFileSync("tar", ["-xf", "-", "-C", source], { input: archive });
	const modules = path.join(checkout, "node_modules");
	await fs
		.symlink(modules, path.join(source, "node_modules"), "dir")
		.catch((error) => {
			if (error.code !== "EEXIST") throw error;
		});
	const { build } = await import(
		pathToFileURL(path.join(modules, "vite/dist/node/index.js")).href
	);
	const { default: vue } = await import(
		pathToFileURL(path.join(modules, "@vitejs/plugin-vue/dist/index.mjs")).href
	);
	const aliases = [
		{ find: "@", replacement: path.join(source, "src") },
		{ find: "pptist", replacement: path.join(source, "src") },
		...["host", "lib", "types", "tools", "components"].map((name) => ({
			find: name,
			replacement: path.join(root, "src", name),
		})),
		...[
			"prosemirror-commands",
			"prosemirror-state",
			"prosemirror-view",
			"prosemirror-model",
			"prosemirror-history",
			"prosemirror-keymap",
			"prosemirror-schema-basic",
			"prosemirror-schema-list",
			"prosemirror-inputrules",
			"prosemirror-dropcursor",
			"prosemirror-gapcursor",
			"prosemirror-transform",
		].map((name) => ({ find: name, replacement: path.join(modules, name) })),
	];
	const result = await build({
		configFile: false,
		root,
		base: "./",
		plugins: [vue()],
		resolve: { alias: aliases, dedupe: ["react", "react-dom", "vue"] },
		esbuild: { jsx: "automatic" },
		css: {
			preprocessorOptions: {
				scss: {
					api: "modern",
					additionalData: `@import '${path.join(source, "src/assets/styles/variable.scss")}';@import '${path.join(source, "src/assets/styles/mixin.scss")}';`,
					silenceDeprecations: ["import", "global-builtin", "color-functions"],
				},
			},
		},
		build: {
			target: "chrome118",
			outDir: outdir,
			emptyOutDir: false,
			cssCodeSplit: false,
			rollupOptions: {
				input: path.join(root, "src/engines/runtime/slides.tsx"),
				onwarn(warning, warn) {
					// React Server Components directives are meaningless in this client bundle.
					if (
						warning.code === "MODULE_LEVEL_DIRECTIVE" &&
						warning.message.includes('"use client"') &&
						warning.id?.includes("/node_modules/")
					)
						return;
					warn(warning);
				},
				output: {
					entryFileNames: "slides.js",
					chunkFileNames: "slides-assets/[name]-[hash].js",
					assetFileNames: "slides-assets/[name]-[hash][extname]",
				},
			},
			reportCompressedSize: false,
			// Loaded offline from the plugin package. The entry needs React, Vue,
			// ProseMirror and the PPTX parser up front (~1.2 MB); ECharts is split
			// into a lazy chunk. Keep a limit so further growth still warns.
			chunkSizeWarningLimit: 1400,
		},
		logLevel: "warn",
	});
	const output = (Array.isArray(result) ? result[0] : result).output;
	await writeBundleLicenses(
		outdir,
		"PPTist",
		output.flatMap((item) =>
			item.type === "chunk" ? Object.keys(item.modules) : [],
		),
	);
	const styles = output
		.filter((item) => item.type === "asset" && item.fileName.endsWith(".css"))
		.map((item) => `<link rel="stylesheet" href="${item.fileName}">`)
		.join("");
	await fs.copyFile(
		path.join(source, "LICENSE"),
		path.join(outdir, "PPTist-LICENSE.txt"),
	);
	await fs.writeFile(
		path.join(outdir, "slides.html"),
		`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'none'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'">${styles}</head><body><div id="editor"></div><script type="module" src="slides.js"></script></body></html>`,
	);
}
