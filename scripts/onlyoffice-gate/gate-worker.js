let initialized;
const ready = new Promise((resolve) => {
	initialized = resolve;
});
var Module = {
	locateFile: (path) => new URL(path, self.location).href,
	onRuntimeInitialized: () => initialized(),
	print: (log) => postMessage({ log }),
	printErr: (log) => postMessage({ log }),
};
importScripts("x2t.js");

onmessage = async ({ data }) => {
	try {
		await ready;
		const fs = Module.FS;
		for (const path of [
			"/working",
			"/working/fonts",
			"/working/media",
			"/working/changes",
			"/working/themes",
		])
			fs.mkdir(path);
		for (const [name, bytes] of data.fonts)
			fs.writeFile("/working/fonts/" + name, new Uint8Array(bytes));
		fs.writeFile("/working/input.pdf", data.original);
		fs.writeFile("/working/changes/changes0.bin", data.changes);
		fs.writeFile(
			"/working/params.xml",
			`<TaskQueueDataConvert>
			<m_sFileFrom>/working/input.pdf</m_sFileFrom>
			<m_sFileTo>/working/output.pdf</m_sFileTo>
			<m_sFontDir>/working/fonts</m_sFontDir>
			<m_sThemeDir>/working/themes</m_sThemeDir>
			<m_bIsNoBase64>false</m_bIsNoBase64>
			<m_bFromChanges>true</m_bFromChanges>
		</TaskQueueDataConvert>`,
		);
		const started = performance.now();
		const code = Module.ccall(
			"main1",
			"number",
			["string"],
			["/working/params.xml"],
		);
		if (code !== 0) throw Error("x2t exited with " + code);
		const bytes = fs.readFile("/working/output.pdf");
		if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-")
			throw Error("x2t did not return a PDF");
		postMessage({ bytes, ms: performance.now() - started });
	} catch (error) {
		postMessage({ error: error.stack || String(error) });
	}
};
