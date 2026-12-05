/** Per-session worker; closing a tab rejects every outstanding conversion. */
export function conversionWorker(url: string | URL) {
	const worker = new Worker(url, { type: "module" });
	let sequence = 0,
		closed = false;
	const pending = new Map<
		number,
		{ resolve: (value: any) => void; reject: (error: Error) => void }
	>();
	const fail = (error: Error) => {
		for (const item of pending.values()) item.reject(error);
		pending.clear();
	};
	worker.onerror = (event) => {
		closed = true;
		worker.terminate();
		fail(Error(event.message || "Document conversion failed."));
	};
	worker.onmessage = ({ data }) => {
		const job = pending.get(data.id);
		if (!job) return;
		pending.delete(data.id);
		data.error ? job.reject(Error(data.error)) : job.resolve(data.value);
	};
	return {
		call<T>(method: string, input: Record<string, unknown>): Promise<T> {
			if (closed) return Promise.reject(Error("This document is closed."));
			return new Promise((resolve, reject) => {
				const id = ++sequence;
				pending.set(id, { resolve, reject });
				try {
					worker.postMessage({ id, method, ...input });
				} catch (error) {
					pending.delete(id);
					reject(error);
				}
			});
		},
		dispose() {
			if (closed) return;
			closed = true;
			worker.terminate();
			fail(Error("This document is closed."));
		},
	};
}
