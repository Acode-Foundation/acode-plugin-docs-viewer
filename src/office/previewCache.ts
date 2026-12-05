import {
	applyTextEdits,
	type OfficeTextModel,
	type RunEdit,
} from "./textModel";

/** Keep one revision, including in-flight work shared by Preview and Save. */
export function createPreviewCache(model: OfficeTextModel) {
	let revision: Record<string, RunEdit> | undefined;
	let result: Promise<ArrayBuffer> | undefined;
	return (edits: Record<string, RunEdit>) => {
		if (revision === edits && result) return result;
		revision = edits;
		const pending = applyTextEdits(model, edits).catch((error) => {
			if (result === pending) {
				revision = undefined;
				result = undefined;
			}
			throw error;
		});
		result = pending;
		return pending;
	};
}
