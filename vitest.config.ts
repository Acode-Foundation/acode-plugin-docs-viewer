import { defineConfig } from "vitest/config";
import { existsSync } from "node:fs";
import path from "node:path";

// The slides engine compiles against the pinned PPTist checkout (scripts/prepare-pptist.mjs).
const pptist = path.resolve(".cache/pptist");
const pptistComponents = path.resolve(".cache/pptist-components/src");
const hasPptist = existsSync(pptist) && existsSync(pptistComponents);
const slideEngineTests = [
	"tests/officeFormatting/slideSelection.test.tsx",
	"tests/officeFormatting/slidesFormatting.test.ts",
];

export default defineConfig({
	resolve: {
		alias: [
			{
				find: "pptxtojson",
				replacement: path.resolve("node_modules/pptxtojson/dist/index.js"),
			},
			...["host", "lib", "types", "tools", "components"].map((name) => ({
				find: name,
				replacement: path.resolve("src", name),
			})),
			...(hasPptist
				? [
						{
							find: /^prosemirror-([a-z-]+)$/,
							replacement: path.join(pptist, "node_modules/prosemirror-$1"),
						},
						{ find: /^pptist\//, replacement: pptistComponents + "/" },
					]
				: []),
		],
	},
	test: {
		globals: true,
		environment: "node",
		include: ["tests/**/*.test.{ts,tsx}", "src/**/__tests__/*.test.ts"],
		exclude: ["**/node_modules/**", ...(hasPptist ? [] : slideEngineTests)],
		setupFiles: ["./tests/setup.ts"],
	},
});
