import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import webpack from "webpack";
import { JSDOM } from "jsdom";
import compilationNamespace from "../scripts/compilationNamespace.mjs";

test(
	"isolates successive watch builds and delayed chunks in the same browser window",
	{ timeout: 15000 },
	async (t) => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), "docs-build-"));
		let watcher, compiler, dom;
		t.after(async () => {
			if (watcher) await new Promise((resolve) => watcher.close(resolve));
			if (compiler) await new Promise((resolve) => compiler.close(resolve));
			dom?.window.close();
			await fs.rm(root, { recursive: true, force: true });
		});
		await fs.writeFile(
			path.join(root, "main.js"),
			`
		__webpack_public_path__ = window.assetBase;
		window.openPlugin = () => import('./plugin.js');
		window.openLate = () => import('./late.js');
	`,
		);
		await fs.writeFile(
			path.join(root, "plugin.js"),
			"export const icons = { old: true };",
		);
		await fs.writeFile(path.join(root, "late.js"), "export const state = {};");
		compiler = webpack({
			mode: "development",
			context: root,
			entry: "./main.js",
			devtool: false,
			output: {
				path: path.join(root, "dist"),
				filename: "main.js",
				chunkFilename: "[name].[contenthash:8].js",
				publicPath: "",
				clean: true,
			},
			plugins: [compilationNamespace],
		});
		let resolveBuild, rejectBuild;
		const nextBuild = () =>
			new Promise((resolve, reject) => {
				resolveBuild = resolve;
				rejectBuild = reject;
			});
		const firstBuild = nextBuild();
		watcher = compiler.watch(
			{ aggregateTimeout: 20, poll: 20 },
			(error, stats) => {
				if (error || stats.hasErrors())
					rejectBuild(error || Error(stats.toString()));
				else resolveBuild();
			},
		);
		const snapshot = async () =>
			new Map(
				await Promise.all(
					(await fs.readdir(path.join(root, "dist"))).map(async (name) => [
						name,
						await fs.readFile(path.join(root, "dist", name), "utf8"),
					]),
				),
			);
		await firstBuild;
		const first = await snapshot();
		dom = new JSDOM("", {
			url: "https://docs.test/",
			runScripts: "outside-only",
		});
		const { window } = dom;
		const pending = [];
		const append = window.document.head.appendChild.bind(window.document.head);
		window.document.head.appendChild = (script) => {
			pending.push(script);
			return append(script);
		};
		function deliver(script, assets) {
			assert.ok(script, "the runtime must request its own chunk");
			const code = assets.get(path.basename(new URL(script.src).pathname));
			assert.ok(code, "the requested chunk belongs to this build");
			window.eval(code);
			script.dispatchEvent(new window.Event("load"));
		}
		window.assetBase = "https://docs.test/first/";
		window.eval(first.get("main.js"));
		const firstPlugin = window.openPlugin();
		deliver(pending.shift(), first);
		assert.equal((await firstPlugin).icons.old, true);
		const firstLate = window.openLate();
		const delayed = pending.shift();
		const oldQueue = Object.keys(window).find((key) =>
			key.startsWith("webpackChunk"),
		);
		const oldRegistry = window[oldQueue];

		const secondBuild = nextBuild();
		await fs.writeFile(
			path.join(root, "plugin.js"),
			"export const icons = { eraser: true };",
		);
		await secondBuild;
		const second = await snapshot();
		window.assetBase = "https://docs.test/second/";
		window.eval(second.get("main.js"));
		const secondPlugin = window.openPlugin();
		deliver(pending.shift(), second);
		assert.equal((await secondPlugin).icons.eraser, true);
		assert.equal((await secondPlugin).icons.old, undefined);
		let secondResolved = false;
		const secondLate = window.openLate().then((value) => {
			secondResolved = true;
			return value;
		});
		const current = pending.shift();
		assert.ok(
			current,
			"new requests must not attach to an older build's script",
		);
		assert.notEqual(
			current.getAttribute("data-webpack"),
			delayed.getAttribute("data-webpack"),
		);
		deliver(delayed, first);
		const firstState = (await firstLate).state;
		assert.equal(secondResolved, false);
		deliver(current, second);
		assert.notEqual((await secondLate).state, firstState);
		assert.equal(
			window[oldQueue],
			oldRegistry,
			"old runtimes retain their own queue",
		);
		assert.equal(pending.length, 0);
	},
);
