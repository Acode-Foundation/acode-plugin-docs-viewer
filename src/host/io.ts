import { createDocumentFile } from "lib/documentFile";
import type { Acode, DocumentInput, FileStat } from "./types";
export const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;
export function assertSize(size: number) {
	if (size > MAX_DOCUMENT_BYTES)
		throw Error("This document is over 100 MB. Choose a smaller file.");
	if (size === 0) throw Error("This document is empty.");
}
export async function readDocument(
	acode: Acode,
	input: DocumentInput,
	onStat?: (stat: FileStat) => void,
) {
	if (input.file) {
		assertSize(input.file.size);
		return input.file;
	}
	if (!input.uri) throw Error("Choose a document to open.");
	const fs = acode.require("fsOperation")(input.uri);
	const stat = await fs.stat();
	onStat?.(stat);
	assertSize(stat.size ?? stat.length ?? 1);
	const bytes = await fs.readFile();
	assertSize(bytes.byteLength);
	if (input.signal?.aborted)
		throw new DOMException("Opening cancelled.", "AbortError");
	return createDocumentFile([bytes], input.name);
}
export function copyName(name: string) {
	return name.replace(/(\.[^.]+)?$/, " (copy)$1");
}
export function isFileAccessError(error: unknown) {
	const value = error as {
		code?: string | number;
		name?: string;
		message?: string;
	} | null;
	return (
		["EACCES", "EPERM", "EROFS", 2, 6].includes(value?.code ?? "") ||
		["NotAllowedError", "SecurityError", "NoModificationAllowedError"].includes(
			value?.name || "",
		) ||
		/permission|access denied|not writable|read[- ]only|securityexception/i.test(
			value?.message || String(error),
		)
	);
}
export function safeName(name: string) {
	const cleaned = name.trim();
	if (
		!cleaned ||
		/[\\/\x00-\x1f]/.test(cleaned) ||
		cleaned === "." ||
		cleaned === ".."
	)
		throw Error("Use a filename without slashes or control characters.");
	return cleaned;
}
export async function chooseSaveDestination(
	acode: Acode,
	dialogs: import("./types").DocumentDialogs,
	suggested: string,
	isActive: () => boolean,
): Promise<
	| (import("./types").SaveResult & { folder: string; exists: boolean })
	| undefined
> {
	const folder = await dialogs.folder("Save document as");
	if (!folder || !isActive()) return;
	let name = suggested;
	while (isActive()) {
		const answer = await dialogs.prompt("Enter file name", name, "filename", {
			required: true,
		});
		if (answer === null || !isActive()) return;
		name = safeName(answer);
		const originalExtension = suggested.match(/\.[^.]+$/)?.[0] || "";
		if (!/\.[^.]+$/.test(name)) name += originalExtension;
		if (!name.toLowerCase().endsWith(originalExtension.toLowerCase()))
			throw Error(`Keep the ${originalExtension} extension for this document.`);
		const uri = acode.require("Url").join(folder, name);
		const exists = await acode.require("fsOperation")(uri).exists();
		if (!isActive()) return;
		if (exists) {
			const choice = await dialogs.select("File already exists", [
				{ value: "overwrite", text: "Overwrite" },
				{ value: "rename", text: "Enter file name" },
			]);
			if (!choice || !isActive()) return;
			if (choice === "rename") continue;
		}
		return { uri, name, folder: folder, exists };
	}
}
