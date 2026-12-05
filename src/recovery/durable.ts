/** Checkpoints contain bytes, never object URLs whose lifetime ends with the iframe. */
export function durableSnapshots() {
	const urls = new Map<string, Promise<string>>();
	return async <T>(value: T): Promise<T> => {
		const pending: Promise<void>[] = [];
		function visit(value: any, assign: (next: any) => void) {
			if (typeof value === "string" && value.startsWith("blob:")) {
				let saved = urls.get(value);
				if (!saved) {
					saved = fetch(value)
						.then((r) => {
							if (!r.ok)
								throw Error("An inserted image could not be backed up.");
							return r.blob();
						})
						.then(
							(blob) =>
								new Promise<string>((resolve, reject) => {
									const reader = new FileReader();
									reader.onload = () => resolve(String(reader.result));
									reader.onerror = () => reject(reader.error);
									reader.readAsDataURL(blob);
								}),
						);
					urls.set(value, saved);
					saved.catch(() => urls.delete(value));
				}
				pending.push(saved.then(assign));
				return;
			}
			if (
				!value ||
				typeof value !== "object" ||
				value instanceof Blob ||
				value instanceof Date ||
				value instanceof ArrayBuffer ||
				ArrayBuffer.isView(value)
			) {
				assign(value);
				return;
			}
			const result: any = Array.isArray(value) ? [] : {};
			assign(result);
			for (const [key, child] of Object.entries(value))
				visit(child, (next) => {
					result[key] = next;
				});
		}
		let result!: T;
		visit(value, (next) => {
			result = next;
		});
		await Promise.all(pending);
		return result;
	};
}
