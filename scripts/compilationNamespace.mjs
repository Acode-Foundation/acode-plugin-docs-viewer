import { randomBytes } from "node:crypto";

export default function compilationNamespace(compiler) {
	compiler.hooks.beforeCompile.tap("DocsCompilationNamespace", () => {
		// Acode can reload a plugin without replacing the page's old chunk queues.
		// Regenerate on every compilation, including rebuilds in the same watcher.
		const name = `acodeDocs_${randomBytes(12).toString("hex")}`;
		compiler.options.output.uniqueName = name;
		compiler.options.output.chunkLoadingGlobal = `webpackChunk${name}`;
	});
}
