import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const scripts = fileURLToPath(new URL("./", import.meta.url));
const root = path.resolve(scripts, "../..");
const cache = path.join(root, ".cache/onlyoffice");
const { assets } = JSON.parse(
	await fs.readFile(path.join(scripts, "assets.json"), "utf8"),
);
const id = process.argv[2] || "sdk-9.3.0";
if (!["sdk-9.3.0", "sdk-9.3.2"].includes(id))
	throw Error("Choose sdk-9.3.0 or sdk-9.3.2");
const selected = [
	assets.find((asset) => asset.id === id),
	assets.find((asset) => asset.id === "x2t"),
];
// Downloads are deliberate and separate: this script never starts a server or installs on a phone.
for (const asset of selected) {
	const hash = createHash("sha512");
	for await (const chunk of createReadStream(path.join(cache, asset.archive)))
		hash.update(chunk);
	if (hash.digest("hex") !== asset.sha512)
		throw Error("Archive checksum mismatch: " + asset.archive);
}
const runtime = path.join(cache, "prepared-" + id);
await fs.mkdir(runtime, { recursive: true });
execFileSync("unzip", [
	"-qo",
	path.join(cache, selected[0].archive),
	"sdkjs/word/*",
	"sdkjs/common/*",
	"sdkjs/pdf/*",
	"fonts/*",
	"web-apps/vendor/jquery/*",
	"web-apps/vendor/xregexp/*",
	"-d",
	runtime,
]);
execFileSync("unzip", [
	"-qo",
	path.join(cache, selected[1].archive),
	"x2t.js",
	"x2t.wasm",
	"-d",
	path.join(runtime, "x2t"),
]);
const entry = path.join(runtime, "web-apps/apps/documenteditor/main");
await fs.mkdir(entry, { recursive: true });
for (const name of ["index.html", "gate.js"])
	await fs.copyFile(path.join(scripts, name), path.join(entry, name));
await fs.copyFile(
	path.join(scripts, "gate-worker.js"),
	path.join(runtime, "x2t/gate-worker.js"),
);
await fs.copyFile(
	"/private/tmp/acode-docs-fixtures/sample.pdf",
	path.join(runtime, "sample.pdf"),
);
console.log(runtime);
