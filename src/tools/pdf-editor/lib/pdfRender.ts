interface CompletedPdfRender {
	status: "completed";
}

interface CancelledPdfRender {
	status: "cancelled";
}

interface FailedPdfRender {
	status: "failed";
	error: unknown;
}

export type PdfRenderOutcome =
	| CompletedPdfRender
	| CancelledPdfRender
	| FailedPdfRender;

export default function observePdfRender(
	promise: Promise<void>,
): Promise<PdfRenderOutcome> {
	return promise.then(
		() => ({ status: "completed" }),
		(error: unknown) =>
			isRenderingCancelled(error)
				? { status: "cancelled" }
				: { status: "failed", error },
	);
}

function isRenderingCancelled(error: unknown) {
	return (
		typeof error === "object" &&
		error !== null &&
		"name" in error &&
		error.name === "RenderingCancelledException"
	);
}
