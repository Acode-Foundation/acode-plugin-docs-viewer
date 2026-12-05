import type { EditorSession } from "./types";
import type { WorkspaceHost } from "host/types";

/** The host owns destinations and I/O; engines own document revisions. */
export function createSessionSave(session: EditorSession, host: WorkspaceHost) {
	let savedRevision = session.getState().revision;
	let disposed = false;
	let saving = false;
	let written = !!host.input?.uri;
	const dirty = () => {
		if (!disposed)
			host.setDirty(
				!written ||
					!!session.getState().pendingInput ||
					(session.getState().dirty ??
						session.getState().revision !== savedRevision),
			);
	};
	const unsubscribe = session.subscribe(dirty);
	dirty();
	return {
		async save(saveAs = false) {
			if (disposed || saving) return false;
			saving = true;
			let writtenRevision: number | undefined;
			try {
				await session.ready;
				await session.commit?.();
				if (disposed || session.getState().readOnly)
					throw Error("This document is read-only.");
				const result = await host.save(async (name) => {
					if (disposed) throw Error("This document is closed.");
					const revision = session.getState().revision;
					const output = await session.serialize(name, revision);
					if (
						disposed ||
						output.revision !== revision ||
						session.getState().revision !== revision
					)
						throw Error(
							"The document changed while preparing the save. Save again to include your latest edits.",
						);
					writtenRevision = revision;
					return output.bytes;
				}, saveAs);
				if (result && !disposed && writtenRevision !== undefined) {
					await session.acknowledgeSave?.(writtenRevision);
					savedRevision = writtenRevision;
					written = true;
				}
				return !!result && !disposed;
			} finally {
				saving = false;
				dirty();
			}
		},
		dispose() {
			disposed = true;
			unsubscribe();
		},
	};
}
