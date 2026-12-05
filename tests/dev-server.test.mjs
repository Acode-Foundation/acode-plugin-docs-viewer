import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { packPlugin, ARCHIVE_NAME } from "../scripts/pack.mjs";
import { startDevServer } from "../scripts/serve.mjs";

async function writeSources(root, { changelog = true } = {}) {
	await fs.mkdir(path.join(root, "dist"), { recursive: true });
	await fs.writeFile(
		path.join(root, "plugin.json"),
		JSON.stringify({ id: "fixture", changelogs: "changelogs.md" }),
	);
	for (const name of [
		"readme.md",
		"icon.png",
		"icon.svg",
		"THIRD_PARTY_NOTICES.md",
		...(changelog ? ["changelogs.md"] : []),
	])
		await fs.writeFile(path.join(root, name), "fixture");
	for (const name of ["main.js", "styles.css"])
		await fs.writeFile(path.join(root, "dist", name), "build");
}

test("serves complete, refreshed plugin ZIPs with CORS without exposing source files", async (t) => {
	const root = await fs.mkdtemp(path.join(os.tmpdir(), "acode-docs-dev-"));
	t.after(() => fs.rm(root, { recursive: true, force: true }));
	await fs.mkdir(path.join(root, "dist"));
	await writeSources(root);
	for (const name of [
		"main.js",
		"demo.js",
		"demo.js.map",
		"index.html",
		"styles.css",
	])
		await fs.writeFile(path.join(root, "dist", name), "first build");
	await packPlugin(root);
	const server = await startDevServer({ root, host: "127.0.0.1", port: 0 });
	t.after(
		() =>
			new Promise((resolve) => {
				server.closeAllConnections();
				server.close(resolve);
			}),
	);
	const url = `http://127.0.0.1:${server.address().port}`;
	const response = await fetch(`${url}/dist.zip`);
	assert.equal(response.status, 200);
	assert.equal(response.headers.get("content-type"), "application/zip");
	assert.equal(response.headers.get("access-control-allow-origin"), "*");
	assert.match(response.headers.get("cache-control"), /no-store/);
	const zip = await JSZip.loadAsync(await response.arrayBuffer(), {
		checkCRC32: true,
	});
	assert.equal(await zip.file("dist/main.js").async("string"), "first build");
	assert.equal(await zip.file("icon.svg").async("string"), "fixture");
	for (const name of ["dist/demo.js", "dist/demo.js.map", "dist/index.html"])
		assert.equal(zip.file(name), null);
	assert.equal(
		(await fetch(`${url}/dist.zip`, { method: "OPTIONS" })).status,
		204,
	);
	const head = await fetch(`${url}/dist.zip`, { method: "HEAD" });
	assert.equal(head.status, 200);
	assert.equal(await head.text(), "");
	assert.equal(
		(await fetch(`${url}/dist.zip`, { method: "POST" })).status,
		405,
	);
	for (const name of [
		"/package.json",
		"/scripts/build.mjs",
		"/dist/main.js",
		"/../package.json",
	])
		assert.equal((await fetch(url + name)).status, 404);

	await fs.writeFile(path.join(root, "dist/main.js"), "second build");
	await packPlugin(root);
	const refreshed = await JSZip.loadAsync(
		await (await fetch(`${url}/${ARCHIVE_NAME}`)).arrayBuffer(),
		{ checkCRC32: true },
	);
	assert.equal(
		await refreshed.file("dist/main.js").async("string"),
		"second build",
	);
	// Packaging failure must leave the last downloadable build intact.
	await fs.rm(path.join(root, "icon.png"));
	await assert.rejects(packPlugin(root));
	assert.deepEqual(
		Buffer.from(await (await fetch(`${url}/dist.zip`)).arrayBuffer()),
		await fs.readFile(path.join(root, ARCHIVE_NAME)),
	);
	assert.ok(!(await fs.readdir(root)).some((name) => name.endsWith(".tmp")));
	await assert.rejects(
		startDevServer({ root, host: "127.0.0.1", port: server.address().port }),
		{ code: "EADDRINUSE" },
	);
});

test("packs without a changelog and drops it from the manifest", async (t) => {
	const root = await fs.mkdtemp(path.join(os.tmpdir(), "acode-docs-pack-"));
	t.after(() => fs.rm(root, { recursive: true, force: true }));
	await writeSources(root, { changelog: false });
	await packPlugin(root);
	const zip = await JSZip.loadAsync(
		await fs.readFile(path.join(root, ARCHIVE_NAME)),
	);
	assert.equal(zip.file("changelogs.md"), null);
	const manifest = JSON.parse(await zip.file("plugin.json").async("string"));
	assert.equal(manifest.id, "fixture");
	assert.equal("changelogs" in manifest, false);
});

test("packs the changelog when it exists", async (t) => {
	const root = await fs.mkdtemp(path.join(os.tmpdir(), "acode-docs-pack-"));
	t.after(() => fs.rm(root, { recursive: true, force: true }));
	await writeSources(root);
	await packPlugin(root);
	const zip = await JSZip.loadAsync(
		await fs.readFile(path.join(root, ARCHIVE_NAME)),
	);
	assert.equal(await zip.file("changelogs.md").async("string"), "fixture");
	const manifest = JSON.parse(await zip.file("plugin.json").async("string"));
	assert.equal(manifest.changelogs, "changelogs.md");
});
