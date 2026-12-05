import { fontFamilies } from "../office/formatting/formattingTools";
import { connectRecovery } from "../recovery/controller";
import { useEffect, useRef, useState } from "react";
import { useHost } from "../host/WorkspaceContext";
import { useActions, useSaveAction, type ActionId } from "../host/actions";
import { toolbar, toolbarIds } from "../host/toolbar";
import type { ToolbarItem } from "../host/types";
import { FrameSession } from "./frameSession";
import { createSessionSave } from "./saveSession";
import { connectQuickTools } from "./quickTools";
import { chooseFontSize } from "./fontSize";
import type { EditorState } from "./types";
import { Loading, Message } from "../App";
import { openSlideshow } from "../office/SlidePreview";
import type { SlideDeck } from "../office/slideDeck";

/** Common host plumbing for the independently gated presentation and workbook engines. */
export default function DirectOffice({
	file,
	kind,
	fallback,
}: {
	file: File;
	kind: "slides" | "sheets";
	fallback: React.ReactNode;
}) {
	const host = useHost(),
		frame = useRef<HTMLIFrameElement>(null),
		session = useRef<FrameSession | undefined>(undefined),
		save = useRef<ReturnType<typeof createSessionSave> | undefined>(undefined);
	const [state, setState] = useState<EditorState>(),
		[failed, setFailed] = useState("");
	const active = useRef(true),
		player = useRef<(() => void) | undefined>(undefined);
	useEffect(() => {
		let removeRecovery: (() => void) | undefined;
		let alive = true,
			unsub: (() => void) | undefined,
			tools: (() => void) | undefined,
			run: (() => void) | undefined;
		active.current = true;
		const keyboard =
			kind === "slides"
				? host.subscribeKeyboard?.((visible) => {
						if (alive && host.isActive())
							void session.current?.setKeyboardVisible(visible).catch(() => {});
					})
				: undefined;
		void Promise.all([
			file.arrayBuffer(),
			host.assetUrl(`engines/${kind}.html`),
		])
			.then(async ([bytes, url]) => {
				if (!alive || !frame.current) return;
				const styles = getComputedStyle(frame.current);
				const theme = Object.fromEntries(
					[
						"primary",
						"secondary",
						"primary-text",
						"secondary-text",
						"accent",
						"card-border",
					].map((name) => [name, styles.getPropertyValue("--" + name).trim()]),
				);
				const current = new FrameSession(
					frame.current,
					url,
					{
						bytes,
						name: file.name,
						readOnly: !!host.input.readOnly,
						theme,
						recovery: host.recovery,
					},
					(id) => void host.executeAction(id),
					(error) => void host.dialogs.error(error),
				);
				session.current = current;
				unsub = current.subscribe(() => {
					if (alive) setState(current.getState());
				});
				await current.ready;
				if (!alive) return;
				setState(current.getState());
				save.current = createSessionSave(current, host);
				removeRecovery = connectRecovery(current, host);
				tools = connectQuickTools(current, host);
				if (kind === "slides")
					run = host.registerRun?.(async () => {
						if (!host.isActive() || player.current) return;
						await current.commit();
						const deck = (await current.execute("preview")) as SlideDeck;
						if (!alive || !host.isActive() || !deck) return;
						player.current = openSlideshow(
							host,
							deck,
							current.getState().page?.index || 0,
							() => {
								player.current = undefined;
							},
						);
					});
			})
			.catch((error) => {
				if (alive) {
					if (host.recovery) void host.dialogs.error(error);
					session.current?.dispose();
					session.current = undefined;
					setFailed(String(error.message || error));
				}
			});
		return () => {
			alive = false;
			removeRecovery?.();
			active.current = false;
			keyboard?.();
			player.current?.();
			run?.();
			tools?.();
			unsub?.();
			save.current?.dispose();
			session.current?.dispose();
			session.current = undefined;
		};
	}, [file, host, kind]);
	useSaveAction(
		(saveAs) => save.current?.save(saveAs) ?? Promise.resolve(false),
	);
	const perform = async (id: ActionId) => {
		const current = session.current;
		if (
			!current ||
			!host.isActive() ||
			!current.getState().capabilities[id]?.enabled
		)
			return;
		if (id === "speaker-notes") return current.execute(id);
		// Finish an inline cell draft before dialogs can blur its input and change
		// the revision underneath the captured selection.
		await current.commit();
		if (!active.current || session.current !== current || !host.isActive())
			return;
		const selection = await current.captureSelection();
		const valid = () =>
			active.current &&
			session.current === current &&
			host.isActive() &&
			current.getState().revision === selection.revision;
		let value: unknown;
		const choose = async (title: string, values: string[]) =>
			host.dialogs.select(
				title,
				values.map((text, index) => ({ value: String(index), text })),
			);
		switch (id) {
			case "font-family":
				value = await host.dialogs.select(
					"Font family",
					fontFamilies.map((value) => ({ value, text: value })),
					(selection.value as { fontFamily?: string }).fontFamily,
				);
				break;
			case "text-highlight":
				value = await host.dialogs.color(
					(selection.value as { highlight?: string }).highlight || "#fde047",
				);
				break;
			case "format":
				value = await chooseFontSize(host.dialogs, selection.value, valid);
				break;
			case "text-color":
			case "fill-color":
				value = await host.dialogs.color(
					String(
						(selection.value as { color?: string; fill?: string })[
							id === "text-color" ? "color" : "fill"
						] || "#222222",
					),
				);
				break;
			case "find":
				value = await host.dialogs.prompt("Find", "", "search");
				break;
			case "go-to":
				value = await host.dialogs.prompt(
					kind === "sheets" ? "Go to cell" : "Go to slide",
					kind === "sheets" ? "A1" : String((state?.page?.index || 0) + 1),
					kind === "sheets" ? "text" : "number",
				);
				if (value !== null && kind === "slides") value = Number(value) - 1;
				break;
			case "comment":
				value = await host.dialogs.prompt(
					`${(selection.value as { comment?: string }).comment ? "Edit" : "Add"} comment · ${(selection.value as { target?: string }).target || "Selected cell"}`,
					String((selection.value as { comment?: string }).comment || ""),
					"textarea",
				);
				break;
			case "insert-shape": {
				const choice = await choose("Shape", [
					"Rectangle",
					"Ellipse",
					"Rounded rectangle",
				]);
				value =
					choice === null
						? null
						: ["rect", "ellipse", "roundRect"][Number(choice)];
				break;
			}
			case "object-order": {
				const choice = await choose("Layer order", [
					"Bring forward",
					"Send backward",
					"Bring to front",
					"Send to back",
				]);
				value =
					choice === null
						? null
						: ["forward", "backward", "front", "back"][Number(choice)];
				break;
			}
			case "object-geometry": {
				const geometry =
					(selection.value as { geometry?: Record<string, number> }).geometry ||
					{};
				value = await host.dialogs.fields(
					"Size and rotation",
					[
						["width", "Width (pt)"],
						["height", "Height (pt)"],
						["rotate", "Rotation (°)"],
					].map(([id, name]) => ({
						id,
						name,
						type: "number",
						value: geometry[id] || 0,
					})),
					{ changedOnly: true },
				);
				break;
			}
			case "move-slide": {
				const { openSlideOrganizer } = await import("../office/SlideOrganizer");
				const deck = (await current.execute("preview")) as SlideDeck;
				const page = current.getState().page;
				if (!valid() || !page?.ids || !deck) return;
				value = await openSlideOrganizer(
					host,
					deck,
					page.ids,
					page.ids[page.index],
					valid,
				);
				break;
			}
			case "move-sheet":
			case "select-sheet":
				value = await choose(
					id.startsWith("move") ? "Move to position" : "Worksheet",
					state?.page?.names ||
						Array.from(
							{ length: state?.page?.count || 0 },
							(_, i) => `Slide ${i + 1}`,
						),
				);
				if (value !== null) value = Number(value);
				break;
			case "add-sheet":
			case "rename-sheet":
				value = await host.dialogs.prompt(
					id === "add-sheet" ? "Worksheet name" : "Rename worksheet",
					id === "rename-sheet"
						? state?.page?.names?.[state.page.index] || ""
						: "",
				);
				break;
			case "number-format":
				value = await host.dialogs.select(
					"Number format",
					[
						["General", "Automatic"],
						["0", "Number"],
						["0.00", "Decimal"],
						["#,##0.00", "Thousands"],
						["0%", "Percent"],
						["yyyy-mm-dd", "Date"],
						["$#,##0.00", "Currency"],
					].map(([value, text]) => ({ value, text })),
				);
				break;
			case "image": {
				const picked = await host.dialogs.pickFile("Insert image");
				if (!picked) {
					value = null;
					break;
				}
				const image = await host.readFile(picked);
				if (
					!/\.(png|jpe?g)$/i.test(image.name) ||
					image.size > 20 * 1024 * 1024
				)
					throw Error("Choose a PNG or JPEG image under 20 MB.");
				value = await new Promise<string>((resolve, reject) => {
					const reader = new FileReader();
					reader.onload = () => resolve(String(reader.result));
					reader.onerror = () => reject(reader.error);
					reader.readAsDataURL(image);
				});
				break;
			}
		}
		if (value === null || !valid()) return;
		if (
			JSON.stringify((await current.captureSelection()).value) !==
				JSON.stringify(selection.value) ||
			!valid()
		)
			return;
		await current.restoreSelection(selection);
		if (!valid()) return;
		await current.execute(id, value);
	};
	const actions = Object.fromEntries(
		Object.keys(state?.capabilities || {})
			.filter((id) => id !== "preview")
			.map((id) => [id, () => perform(id as ActionId)]),
	);
	const presentation: Parameters<typeof toolbar>[0] = {};
	for (const [id, capability] of Object.entries(state?.capabilities || {})) {
		if (!toolbarIds.includes(id as (typeof toolbarIds)[number])) continue;
		// Every visible tool comes from the same catalog used by Word/PDF.
		if (
			["preview", "undo", "redo", "select-sheet", "find", "go-to"].includes(id)
		)
			continue;
		const item: Partial<ToolbarItem> = {
			disabled: !capability.enabled,
			pressed: capability.selected,
		};
		if (id === "speaker-notes") item.expanded = !!capability.selected;
		if (id === "format") {
			item.label =
				state?.fontSize == null
					? "Font size (mixed)"
					: `Font size (${state.fontSize} pt)`;
			item.value = state?.fontSize == null ? "—" : String(state.fontSize);
		}
		if (id === "comment")
			item.label = capability.selected ? "Edit comment" : "Add comment";
		if (id === "delete-object") {
			item.label =
				state?.selection?.kind === "slide"
					? "Delete slide"
					: state?.selection?.kind === "sheet"
						? "Delete worksheet"
						: state?.selection?.kind === "rows"
							? "Delete rows"
							: state?.selection?.kind === "columns"
								? "Delete columns"
								: "Delete object";
		}
		presentation[id as keyof typeof presentation] = item;
	}
	useActions(
		failed ? { "document-info": () => host.dialogs.error(failed) } : actions,
		failed ? {} : toolbar(presentation, !!state?.busy),
		!!state || !!failed,
	);
	if (failed)
		return host.recovery ? (
			<Message text={`Your recovered draft was kept. ${failed}`} />
		) : (
			<>{fallback}</>
		);
	return (
		<div className="direct-editor">
			{!state && <Loading />}
			<iframe
				ref={frame}
				className="direct-editor-frame"
				title={kind === "slides" ? "Presentation editor" : "Spreadsheet editor"}
				sandbox="allow-scripts allow-same-origin"
				referrerPolicy="no-referrer"
			/>
		</div>
	);
}
