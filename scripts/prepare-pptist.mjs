import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
const destination = new URL("../.cache/pptist/", import.meta.url).pathname;
const revision = "e4912589ffdbec389fcc1bf25a85852dfe3040a8";
await fs.mkdir(destination, { recursive: true });
try {
	execFileSync("git", ["rev-parse", "--git-dir"], {
		cwd: destination,
		stdio: "pipe",
	});
} catch {
	execFileSync("git", ["init"], { cwd: destination, stdio: "inherit" });
}
try {
	execFileSync("git", ["cat-file", "-e", revision + "^{commit}"], {
		cwd: destination,
		stdio: "pipe",
	});
} catch {
	execFileSync(
		"git",
		[
			"fetch",
			"--depth=1",
			"https://github.com/pipipi-pikachu/PPTist.git",
			revision,
		],
		{ cwd: destination, stdio: "inherit" },
	);
}
// Refuse to discard local source edits when bootstrapping the build dependency.
if (
	execFileSync("git", ["status", "--porcelain"], {
		cwd: destination,
		encoding: "utf8",
	}).trim()
)
	throw Error(
		"The PPTist cache has local changes; preserve them before preparing a clean dependency checkout.",
	);
execFileSync("git", ["checkout", "--detach", revision], {
	cwd: destination,
	stdio: "inherit",
});
execFileSync("npm", ["ci", "--ignore-scripts"], {
	cwd: destination,
	stdio: "inherit",
});
