import { writeBundleLicenses } from "./bundle-licenses.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { buildSlides } from "./build-slides.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));

export async function buildWord(outdir) {
	await fs.mkdir(outdir, { recursive: true });
	await build({
		entryPoints: [path.join(root, "src/engines/runtime/word.ts")],
		outdir,
		bundle: true,
		format: "esm",
		platform: "browser",
		target: "chrome118",
		minify: true,
	});
	const source = path.join(
		root,
		"src/engines/runtime/node_modules/superdoc/dist",
	);
	await fs.copyFile(
		path.join(source, "superdoc.min.js"),
		path.join(outdir, "superdoc.min.js"),
	);
	await fs.copyFile(
		path.join(source, "style.css"),
		path.join(outdir, "word.css"),
	);
	await fs.copyFile(
		path.join(source, "../LICENSE"),
		path.join(outdir, "SuperDoc-LICENSE.txt"),
	);
	await fs.copyFile(
		path.join(root, "src/engines/runtime/sources.json"),
		path.join(outdir, "sources.json"),
	);
	await fs.copyFile(
		path.join(root, "node_modules/@fontsource/noto-sans/LICENSE"),
		path.join(outdir, "Noto-Sans-LICENSE.txt"),
	);
	await fs.copyFile(
		path.join(
			root,
			"node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff2",
		),
		path.join(outdir, "noto-sans.woff2"),
	);
	await fs.appendFile(
		path.join(outdir, "word.css"),
		'\n@font-face{font-family:"Noto Sans";src:url("noto-sans.woff2") format("woff2");font-style:normal;font-weight:400;font-display:swap}\n' +
			(await fs.readFile(
				path.join(root, "src/engines/runtime/wordViewport.css"),
				"utf8",
			)),
	);
	await fs.writeFile(
		path.join(outdir, "word.html"),
		`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'"><link rel="stylesheet" href="word.css"><style>html,body,#editor{height:100%;width:100%;margin:0;overflow:hidden}body{background:#282c34}#editor{overflow:auto}</style></head><body><div id="editor"></div><script src="superdoc.min.js"></script><script type="module" src="word.js"></script></body></html>`,
	);
}

export async function buildSheets(outdir) {
	await fs.mkdir(outdir, { recursive: true });
	const result = await build({
		entryPoints: [
			path.join(root, "src/engines/runtime/sheets.ts"),
			path.join(root, "src/engines/runtime/conversionWorker.ts"),
		],
		outdir,
		bundle: true,
		metafile: true,
		minify: true,
		format: "esm",
		platform: "browser",
		target: "chrome118",
		define: { "process.env.NODE_ENV": '"production"' },
	});

	await writeBundleLicenses(
		outdir,
		"Univer-ExcelJS",
		Object.keys(result.metafile.inputs),
	);
	await fs.writeFile(
		path.join(outdir, "sheets.html"),
		`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'none'; worker-src 'self' blob:"><link rel="stylesheet" href="sheets.css"><style>html,body{height:100%;width:100%;margin:0;overflow:hidden}body{display:flex;flex-direction:column}#editor{flex:1;min-height:0;overflow:hidden}.docs-formula-bar{display:flex;align-items:center;gap:12px;min-height:44px;padding:0 12px;border-bottom:1px solid var(--card-border,#ddd);font:14px system-ui;background:var(--primary,white);color:var(--primary-text,#222)}.docs-formula-bar>span{min-width:40px}.docs-formula-bar>input{min-height:44px;min-width:0;flex:1;border:0;outline-offset:-2px;font:inherit;background:transparent;color:inherit}</style></head><body><div id="editor"></div><script type="module" src="sheets.js"></script></body></html>`,
	);
	for (const [folder, name] of [
		["exceljs", "ExcelJS"],
		["echarts", "ECharts"],
		["@univerjs/core", "Univer"],
	]) {
		const source = path.join(root, "node_modules", folder);
		const license = (await fs.readdir(source)).find((file) =>
			/^LICENSE(?:\.|$)/i.test(file),
		);
		if (!license) throw Error(`Missing license for ${folder}`);
		await fs.copyFile(
			path.join(source, license),
			path.join(outdir, name + "-LICENSE.txt"),
		);
	}
}
export async function buildOffice(outdir) {
	await buildWord(outdir);
	await buildSheets(outdir);
	await buildSlides(outdir);
}

export async function buildEngines(
	outdir = path.join(root, ".cache/engine-gates"),
) {
	await fs.mkdir(outdir, { recursive: true });
	await buildSheets(outdir);
	await build({
		entryPoints: [
			path.join(root, "src/engines/runtime/pdf.ts"),
			path.join(root, "src/engines/runtime/pdfWorker.ts"),
		],
		outdir,
		bundle: true,
		format: "esm",
		platform: "browser",
		target: "chrome118",
		plugins: [
			{
				name: "mupdf-assets",
				setup(build) {
					build.onResolve({ filter: /^mupdf$/ }, () => ({
						path: "./mupdf/mupdf.js",
						external: true,
					}));
				},
			},
		],
	});
	await fs.cp(
		path.join(root, "node_modules/mupdf/dist"),
		path.join(outdir, "mupdf"),
		{ recursive: true },
	);
	await buildWord(outdir);
	await buildSlides(outdir);
	await fs.writeFile(
		path.join(outdir, "pdf.html"),
		`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src blob:; connect-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'"><style>html,body{margin:0;background:#282c34}#editor{transform-origin:top left}.pdf-page{position:relative;background:#fff;margin-bottom:12px}.pdf-page>img{position:absolute;width:100%;height:100%}.pdf-line{position:absolute;white-space:pre;overflow:hidden;color:transparent;caret-color:#2563eb;outline:none}.pdf-line:focus{color:#000;background:white;outline:1px solid #2563eb}</style></head><body><div id="editor"></div><script type="module" src="pdf.js"></script></body></html>`,
	);
}
if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
	await buildEngines();
