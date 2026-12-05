import { importWorkbook, exportWorkbook } from "./sheetAdapter";
let source: ArrayBuffer;
self.onmessage = async ({ data }) => {
	try {
		let value: unknown;
		if (data.method === "open") {
			source = data.bytes;
			value = (await importWorkbook(source, data.name)).data;
		} else if (data.method === "save")
			value = await exportWorkbook(data.snapshot, data.name, source);
		else throw Error("Unknown conversion operation.");
		self.postMessage({ id: data.id, value });
	} catch (error) {
		self.postMessage({
			id: data.id,
			error: String((error as Error).message || error),
		});
	}
};
