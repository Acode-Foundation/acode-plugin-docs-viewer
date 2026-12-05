/** Cordova replaces window.File with a filesystem descriptor, not a Blob. */
export function createDocumentFile(
	parts: BlobPart[],
	name: string,
	options: FilePropertyBag = {},
): File {
	return Object.assign(new Blob(parts, options), {
		name,
		lastModified: options.lastModified ?? Date.now(),
		webkitRelativePath: "",
	});
}
