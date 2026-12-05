interface NativeClipboard {
	paste(
		resolve: (text: string) => void,
		reject: (error: unknown) => void,
	): void;
	copy(
		text: string,
		resolve: () => void,
		reject: (error: unknown) => void,
	): void;
}
function nativeClipboard() {
	const api = (
		globalThis as typeof globalThis & {
			cordova?: { plugins?: { clipboard?: NativeClipboard } };
		}
	).cordova?.plugins?.clipboard;
	if (!api) throw Error("The device clipboard is unavailable.");
	return api;
}
export const clipboard = {
	readText: () =>
		new Promise<string>((resolve, reject) =>
			nativeClipboard().paste(resolve, reject),
		),
	writeText: (text: string) =>
		new Promise<void>((resolve, reject) =>
			nativeClipboard().copy(text, resolve, reject),
		),
};
