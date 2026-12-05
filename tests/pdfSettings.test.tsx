// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { WorkspaceContext } from "../src/host/WorkspaceContext";
import { createActionRegistry } from "../src/host/actionRegistry";
import type { WorkspaceHost } from "../src/host/types";
import PdfWorkspace from "../src/tools/pdf-editor/PdfWorkspace";
import { createPdfSession } from "../src/tools/pdf-editor/lib/pdfSessionReducer";
import type { PdfAnnotation } from "../src/types/pdf";

vi.mock("../src/tools/pdf-editor/PdfViewer", () => ({ default: () => null }));
vi.mock("../src/tools/pdf-editor/PdfPageOrganizer", () => ({
	default: () => null,
}));
vi.mock("../src/tools/pdf-editor/SignatureDialog", () => ({
	default: () => null,
	createTypedSignature: vi.fn(),
}));
afterEach(cleanup);

function setup() {
	const registry = createActionRegistry();
	const dialogs = {
		busy: false,
		prompt: vi.fn<() => Promise<string | null>>(async () => null),
		select: vi.fn<() => Promise<string | null>>(async () => null),
		color: vi.fn(async () => null),
	};
	let active = true;
	const host = {
		...registry,
		dialogs,
		input: {},
		isActive: () => active,
	} as unknown as WorkspaceHost;
	const pdf = {
		recoveryView: { zoom: 100, page: "page", left: 0, top: 0 },
		updateRecoveryView: vi.fn(),
		session: createPdfSession([
			{
				id: "page",
				sourceId: "source",
				sourceIndex: 0,
				rotation: 0,
				width: 600,
				height: 800,
			},
		]),
		dispatch: vi.fn(),
	} as unknown as ComponentProps<typeof PdfWorkspace>["pdf"];
	const content = () => (
		<WorkspaceContext value={host}>
			<PdfWorkspace
				pdf={{ ...pdf }}
				currentPageId="page"
				onCurrentPageId={() => {}}
			/>
		</WorkspaceContext>
	);
	const view = render(content());
	return {
		registry,
		dialogs,
		pdf,
		setActive: (value: boolean) => {
			active = value;
		},
		update: (patch: Partial<typeof pdf.session>) => {
			pdf.session = { ...pdf.session, ...patch };
			view.rerender(content());
		},
		settings: () =>
			act(async () => {
				await registry.actions["tool-settings"]?.();
			}),
	};
}

it("shows size settings only for ink/text and keeps Color a separate action", async () => {
	const f = setup();
	const settings = () =>
		f.registry.getToolbar().find((item) => item.id === "tool-settings");
	for (const activeTool of ["select", "highlight", "signature"] as const) {
		f.update({ activeTool });
		expect(settings()).toBeUndefined();
		await f.settings();
	}
	f.update({ activeTool: "pen" });
	expect(settings()?.label).toBe("Pen width");
	f.dialogs.select.mockResolvedValueOnce("8");
	await f.settings();
	expect(f.pdf.dispatch).toHaveBeenLastCalledWith(
		expect.objectContaining({ type: "update-ink-session-style", width: 8 }),
	);
	f.update({ activeTool: "text" });
	expect(settings()?.label).toBe("Text size");
	await f.settings();
	expect(f.dialogs.prompt).toHaveBeenCalledWith(
		"Text size (6–144 pt)",
		expect.any(String),
		"number",
		expect.any(Object),
	);
	for (const kind of ["highlight", "image", "signature"] as const) {
		f.update({
			activeTool: "select",
			annotations: [{ id: "object", pageId: "page", kind } as PdfAnnotation],
			selectedAnnotationId: "object",
		});
		expect(settings()).toBeUndefined();
		await f.settings();
	}
	expect(f.dialogs.color).not.toHaveBeenCalled();
	expect(
		f.registry.getToolbar().some((item) => item.id === "annotation-color"),
	).toBe(true);
});

it("preserves selected text on cancellation, unchanged size and stale dialog results", async () => {
	const f = setup();
	const text: PdfAnnotation = {
		id: "text",
		pageId: "page",
		kind: "text",
		color: "#000000",
		fontSize: 12,
		text: "Keep",
		x: 0.1,
		y: 0.1,
		width: 0.2,
		height: 0.1,
	};
	f.update({ annotations: [text], selectedAnnotationId: text.id });
	await f.settings();
	f.dialogs.prompt.mockResolvedValueOnce("12");
	await f.settings();
	for (const invalidate of [
		() => f.update({ selectedAnnotationId: undefined }),
		() => f.setActive(false),
	]) {
		f.update({ selectedAnnotationId: text.id });
		let resolve!: (value: string) => void;
		f.dialogs.prompt.mockReturnValueOnce(
			new Promise((done) => {
				resolve = done;
			}),
		);
		const pending = f.registry.actions["tool-settings"]!();
		invalidate();
		await act(async () => {
			resolve("24");
			await pending;
		});
	}
	expect(f.pdf.dispatch).not.toHaveBeenCalled();
	expect(f.pdf.session.annotations[0]).toBe(text);
	f.setActive(true);
	f.dialogs.prompt.mockResolvedValueOnce("24");
	await f.settings();
	expect(f.pdf.dispatch).toHaveBeenCalledExactlyOnceWith({
		type: "update-annotation",
		annotation: expect.objectContaining({
			id: "text",
			fontSize: 24,
			text: "Keep",
		}),
	});
});
