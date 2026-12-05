import fs from "node:fs/promises";
import path from "node:path";
import webpack from "webpack";
import MiniCssExtractPlugin from "mini-css-extract-plugin";
import { packPlugin } from "./pack.mjs";
import { startDevServer } from "./serve.mjs";
import { buildOffice } from "./build-engines.mjs";
import compilationNamespace from "./compilationNamespace.mjs";
const root = process.cwd();
const watch = process.argv.includes("--watch");
const serve = process.argv.includes("--serve");
let server,
	watcher,
	stopping = false;
const compiler = webpack({
	mode: watch ? "development" : "production",
	target: ["web", "es5"],
	entry: { main: "./src/main.ts" },
	output: {
		path: path.join(root, "dist"),
		filename: "[name].js",
		chunkFilename: "[name].[contenthash:8].js",
		publicPath: "",
		clean: true,
		globalObject: "self",
	},
	resolve: {
		modules: [path.join(root, "src"), "node_modules"],
		extensions: [".tsx", ".ts", ".js", ".mjs"],
		fallback: { fs: false, path: false, crypto: false },
	},
	module: {
		rules: [
			{
				test: /\.[cm]?[jt]sx?$/,
				exclude: /node_modules/,
				use: {
					loader: "babel-loader",
					options: {
						presets: [
							[
								"@babel/preset-env",
								{ targets: { chrome: "49" }, modules: false },
							],
							// Babel 8 otherwise picks the dev JSX runtime whenever NODE_ENV is unset.
							[
								"@babel/preset-react",
								{ runtime: "automatic", development: watch },
							],
							"@babel/preset-typescript",
						],
					},
				},
			},
			{
				test: /\.(css|scss)$/,
				use: [
					MiniCssExtractPlugin.loader,
					{ loader: "css-loader", options: { url: true } },
					"sass-loader",
				],
			},
			{ test: /\.svg$/, resourceQuery: /raw/, type: "asset/source" },
			{
				test: /\.(woff2?|ttf|png|svg)$/,
				resourceQuery: { not: [/raw/] },
				type: "asset/inline",
			},
		],
	},
	plugins: [
		compilationNamespace,
		new MiniCssExtractPlugin({
			filename: "styles.css",
			chunkFilename: "styles.css",
			runtime: false,
		}),
	],
	optimization: {
		splitChunks: {
			cacheGroups: {
				styles: {
					name: "styles",
					type: "css/mini-extract",
					chunks: "all",
					enforce: true,
				},
			},
		},
	},
	devtool: watch ? "source-map" : false,
	watchOptions: { ignored: /node_modules/ },
	performance: { hints: false },
	stats: "errors-warnings",
});
// Iframe sources are built by esbuild, so webpack cannot discover them as imports.
compiler.hooks.afterCompile.tapPromise(
	"DocsRuntimeSources",
	async (compilation) => {
		const runtime = path.join(root, "src/engines/runtime");
		for (const file of await fs.readdir(runtime, { withFileTypes: true })) {
			if (file.isFile())
				compilation.fileDependencies.add(path.join(runtime, file.name));
		}
	},
);
async function assets() {
	await buildOffice(path.join(root, "dist/engines"));
	for (const dir of ["cmaps", "standard_fonts", "wasm"])
		await fs.cp(
			path.join(root, "node_modules/pdfjs-dist", dir),
			path.join(root, "dist/pdf-assets", dir),
			{ recursive: true },
		);
	await fs.copyFile(
		path.join(root, "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"),
		path.join(root, "dist/pdf.worker.mjs"),
	);
}
// Await assets and packaging before webpack can start another watch compilation.
compiler.hooks.done.tapPromise("DocsWorkspaceAssets", async (stats) => {
	if (stats.hasErrors()) return;
	// Production React has no jsxDEV; a dev-runtime chunk blanks every document tab.
	if (!watch)
		for (const asset of stats.compilation.getAssets())
			if (
				asset.name.endsWith(".js") &&
				(
					await fs.readFile(path.join(root, "dist", asset.name), "utf8")
				).includes("jsxDEV")
			)
				throw Error(`${asset.name} uses the development JSX runtime.`);
	await assets();
	if (serve && !stopping) {
		await packPlugin(root);
		if (!server && !stopping) server = await startDevServer({ root });
	}
});
const done = (error, stats) => {
	if (error || stats?.hasErrors()) {
		console.error(error || stats.toString());
		if (error && watch) void shutdown(1);
		else if (!watch) process.exitCode = 1;
		return;
	}
	console.log(
		stats.toString({ all: false, errors: true, warnings: true, timings: true }),
	);
	console.log("Built document workspace and offline PDF assets.");
};
async function shutdown(code) {
	if (stopping) return;
	stopping = true;
	process.exitCode = code;
	if (watcher) await new Promise((resolve) => watcher.close(resolve));
	await new Promise((resolve) => compiler.close(resolve));
	if (server) {
		server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve));
	}
}
if (watch) {
	process.once("SIGINT", () => void shutdown(130));
	process.once("SIGTERM", () => void shutdown(143));
	watcher = compiler.watch({}, done);
} else
	compiler.run((error, stats) => {
		done(error, stats);
		compiler.close(() => {});
	});
