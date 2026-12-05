import manifest from "../plugin.json";
const acode = window.acode;
let plugin: { destroy: () => Promise<void> } | undefined;
if (acode) {
	acode.setPluginInit(manifest.id, async (baseUrl, page) => {
		__webpack_public_path__ = baseUrl.replace(/\/?$/, "/") + "dist/";
		try {
			const module = await import("./plugin");
			plugin = await module.initialize(acode, baseUrl, page);
		} catch (error) {
			await acode.require("confirm")(
				"Docs Workspace unavailable",
				"Update Android System WebView and restart Acode. If it is already current, reinstall the plugin. " +
					(error instanceof Error ? error.message : ""),
			);
		}
	});
	acode.setPluginUnmount(manifest.id, async () => {
		await plugin?.destroy();
		plugin = undefined;
	});
}
