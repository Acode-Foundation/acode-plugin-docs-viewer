import "../../polyfill/crypto";
import installObjectInteractions from "../../lib/objectInteractions";
import "../../components/ObjectInteractions.scss";
import "../../components/ToolIconButton.scss";
import {
	extraFormattingTools,
	extraFormattingCapabilities,
} from "../../office/formatting/formattingTools";
import {
	slideExtraStyle,
	executeSlideFormatting,
	restoreSlideTextSelection,
} from "../../office/formatting/slidesFormatting";
import installObjectHold from "../../lib/objectInteractions";
import resizeSlideObject from "../../office/formatting/slideResize";
import { finishSlideComposition } from "./slideComposition";
import { SpeakerNotes } from "../../office/SpeakerNotes";
import { installSlideTouch } from "./slideTouch";
import { recoveryValue } from "../../recovery/controller";
import { durableSnapshots } from "../../recovery/durable";
import { slideFit, revealSlideCaret } from "./slideViewport";
import { useEffect, useRef, useState } from "react";
import equal from "fast-deep-equal";
import { createRoot } from "react-dom/client";
import { createApp } from "vue";
import {
	initProsemirrorEditor,
	createDocument,
} from "pptist/utils/prosemirror";
import ResizeHandler from "pptist/views/Editor/Canvas/Operate/ResizeHandler.vue";
import { TextSelection, AllSelection } from "prosemirror-state";
import { toggleMark } from "prosemirror-commands";
import { DOMSerializer } from "prosemirror-model";
import type { EditorView } from "prosemirror-view";
import { serve } from "./bridge";
import {
	readPresentation,
	savePresentation,
	presentationDeck,
	newSlideId,
	type PresentationModel,
	type SlideObject,
	type EditableSlide,
} from "../../office/presentationModel";
import { slideTextUnits } from "../../office/slideText";
import { SlideScene } from "../../office/SlideScene";
import OfficeSlideThumbnails from "../../office/OfficeSlideThumbnails";
import { slideFormatting } from "./slideFormatting";
import { slideHistory } from "./slideHistory";
import { contentState } from "../contentState";
import { installPinchZoom } from "../../viewport/pinch";
import type { EditorSession, EditorState, EditorSelection } from "../types";
import type { ActionId } from "../../host/actions";
import "prosemirror-view/style/prosemirror.css";
import "pptist/assets/styles/prosemirror.scss";
import "../../office/office.scss";
import "./slides.css";

installObjectInteractions(document);

const htmlOf = (view: EditorView) => {
	const wrapper = document.createElement("div");
	wrapper.append(
		DOMSerializer.fromSchema(view.state.schema).serializeFragment(
			view.state.doc.content,
		),
	);
	return slideTextUnits(wrapper.innerHTML, "px", "pt");
};
const textDocuments = new WeakMap<object, ReturnType<typeof createDocument>>();
function sameText(a: object, aText: string, b: object, bText: string) {
	if (aText === bText) return true;
	const parse = (key: object, html: string) => {
		let doc = textDocuments.get(key);
		if (!doc) {
			doc = createDocument(slideTextUnits(html, "pt", "px"));
			// The schema omits default paragraph alignment when it serializes.
			// Compare its canonical content so explicit "left" and default agree.
			const wrapper = document.createElement("div");
			wrapper.append(
				DOMSerializer.fromSchema(doc.type.schema).serializeFragment(
					doc.content,
				),
			);
			doc = createDocument(wrapper.innerHTML);
			textDocuments.set(key, doc);
		}
		return doc;
	};
	return parse(a, aText).eq(parse(b, bText));
}
function samePresentation(a: PresentationModel, b: PresentationModel) {
	return (
		equal(a.size, b.size) &&
		a.slides.length === b.slides.length &&
		a.slides.every((slide, i) => {
			const other = b.slides[i];
			if (slide === other) return true;
			const { objects, notes, ...meta } = slide,
				{ objects: others, notes: otherNotes, ...otherMeta } = other;
			return (
				equal(meta, otherMeta) &&
				sameText(slide, notes, other, otherNotes) &&
				objects.length === others.length &&
				objects.every((object, j) => {
					const otherObject = others[j];
					if (object === otherObject) return true;
					const { html = "", ...properties } = object,
						{ html: otherHtml = "", ...otherProperties } = otherObject;
					return (
						equal(properties, otherProperties) &&
						sameText(object, html, otherObject, otherHtml)
					);
				})
			);
		})
	);
}
export async function openSlides(input: {
	bytes: ArrayBuffer;
	recovery?: import("../../recovery/store").RecoveryPayload;
	name: string;
	readOnly: boolean;
	haptic?: () => void;
}): Promise<EditorSession> {
	const recovered = recoveryValue<{
		model: PresentationModel;
		saved: PresentationModel;
		slide: string;
		scale: number;
		automaticFit: boolean;
		notesOpen: boolean;
		left: number;
		top: number;
	}>(input.recovery, "slides");
	const durable = durableSnapshots();
	const source = await readPresentation(input.bytes),
		history = slideHistory(recovered?.model || source.model, samePresentation),
		content = contentState(source.model, samePresentation),
		readOnly = input.readOnly || !!source.readOnlyReason;
	if (recovered) content.restore(recovered.saved);
	let revision = 0,
		index = Math.max(
			0,
			history.value.slides.findIndex((s) => s.id === recovered?.slide),
		),
		selected = "",
		editing = "",
		surface = 0,
		disposed = false,
		busy = false,
		scale = recovered?.scale || 1,
		notesOpen = recovered?.notesOpen || false;
	let formatting = false,
		keyboardVisible = false,
		caretFrame = 0,
		automaticFit = recovered?.automaticFit ?? true;
	let measureSlide: ((force?: boolean) => void) | undefined;
	let stageElement: HTMLElement | null = null;
	let lastScroll = { left: recovered?.left || 0, top: recovered?.top || 0 };
	const revealCaret = () => {
		if (caretFrame || disposed) return;
		caretFrame = requestAnimationFrame(() => {
			caretFrame = 0;
			if (
				stageElement?.clientWidth &&
				stageElement.clientHeight &&
				view &&
				editing !== "notes" &&
				!disposed
			)
				revealSlideCaret(
					stageElement,
					view.coordsAtPos(view.state.selection.head),
				);
		});
	};
	let view: EditorView | undefined,
		preview: SlideObject | undefined,
		gestureCancel: (() => void) | undefined;
	const listeners = new Set<() => void>();
	const viewFormats = new WeakMap<
		EditorView["state"],
		ReturnType<typeof slideFormatting>
	>();
	const objectFormats = new WeakMap<
		SlideObject,
		ReturnType<typeof slideFormatting>
	>();
	function currentFormat() {
		const object = selectedObject(),
			fallback = editing === "notes" ? 12 : object?.defaultFontSize || 24;
		if (view) {
			let result = viewFormats.get(view.state);
			if (!result) {
				result = slideFormatting(
					view,
					fallback,
					getComputedStyle(view.dom).color,
				);
				viewFormats.set(view.state, result);
			}
			return result;
		}
		if (!object) return slideFormatting(undefined, fallback);
		let result = objectFormats.get(object);
		if (!result) {
			const doc = createDocument(
				slideTextUnits(object.html || "<p></p>", "pt", "px"),
			);
			result = slideFormatting(
				{ state: { doc, selection: new AllSelection(doc), storedMarks: null } },
				fallback,
			);
			objectFormats.set(object, result);
		}
		return result;
	}
	const lifetime = new AbortController();
	let endingComposition: Promise<boolean> | undefined;
	function finishComposition() {
		if (endingComposition) return endingComposition;
		if (!view?.composing) return Promise.resolve(true);
		return (endingComposition ||= finishSlideComposition(
			view,
			lifetime.signal,
		).finally(() => {
			endingComposition = undefined;
		}));
	}
	let state: EditorState;
	const slide = () => history.value.slides[index];
	const selectedObject = () =>
		slide().objects.find((object) => object.id === selected);
	const usable = () => !readOnly && !disposed && !busy;
	const publish = () => {
		state = readState();
		for (const fn of listeners) fn();
		render();
	};
	const update = (model: PresentationModel, group = "") => {
		if (!usable() || !history.change(model, group)) return;
		revision++;
		publish();
	};
	function updateSlide(updated: EditableSlide, group = "") {
		const model = history.value;
		update(
			{
				...model,
				slides: model.slides.map((s, i) => (i === index ? updated : s)),
			},
			group,
		);
	}
	function updateObject(updated: SlideObject, group = "") {
		const current = slide();
		updateSlide(
			{
				...current,
				objects: current.objects.map((object) =>
					object.id === updated.id ? updated : object,
				),
			},
			group,
		);
	}
	function endEditing() {
		view?.destroy();
		view = undefined;
		editing = "";
	}
	async function choose(id: string) {
		const before = surface;
		if (
			(view?.composing || endingComposition) &&
			(!(await finishComposition()) || before !== surface || disposed)
		)
			return;
		if (id === selected && !(editing === "notes" && !id)) return;
		gestureCancel?.();
		endEditing();
		selected = id;
		surface++;
		publish();
	}
	async function go(next: number) {
		const before = surface;
		if (
			(view?.composing || endingComposition) &&
			(!(await finishComposition()) || before !== surface || disposed)
		)
			return;
		if (
			!Number.isInteger(next) ||
			next < 0 ||
			next >= history.value.slides.length ||
			next === index
		)
			return;
		gestureCancel?.();
		endEditing();
		index = next;
		selected = "";
		surface++;
		scale = 1;
		publish();
	}
	async function beginText(
		id: string,
		container: HTMLElement,
		point?: { x: number; y: number },
		focus = true,
	) {
		const before = surface;
		if (
			(view?.composing || endingComposition) &&
			(!(await finishComposition()) || before !== surface || disposed)
		)
			return;
		if (!usable()) return;
		const object = slide().objects.find((object) => object.id === id);
		if (
			id === "notes"
				? !slide().notesEditable
				: !object || !["text", "shape"].includes(object.kind)
		)
			return;
		endEditing();
		editing = id;
		selected = id;
		surface++;
		container.replaceChildren();
		container.style.visibility = "visible";
		container.style.fontSize =
			(id === "notes" ? 12 : object?.defaultFontSize || 24) + "px";
		view = initProsemirrorEditor(
			container,
			slideTextUnits(
				id === "notes" ? slide().notes : object!.html || "<p></p>",
				"pt",
				"px",
			),
			{
				editable: () => usable(),
				handleScrollToSelection: () => {
					revealCaret();
					return true;
				},
				dispatchTransaction(transaction) {
					if (!view || !usable()) return;
					view.updateState(view.state.apply(transaction));
					if (transaction.docChanged || transaction.selectionSet) revealCaret();
					if (transaction.docChanged) {
						const html = htmlOf(view);
						if (editing === "notes")
							updateSlide(
								{ ...slide(), notes: html },
								formatting ? "" : "notes:" + slide().id,
							);
						else {
							const object = selectedObject();
							if (object)
								updateObject(
									{ ...object, html },
									formatting ? "" : "text:" + object.id,
								);
						}
					} else {
						state = readState();
						listeners.forEach((fn) => fn());
					}
				},
				handleDOMEvents: { drop: () => true },
			},
		);
		if (point) {
			const position = view.posAtCoords({ left: point.x, top: point.y });
			if (position)
				view.dispatch(
					view.state.tr.setSelection(
						TextSelection.near(view.state.doc.resolve(position.pos)),
					),
				);
		}
		if (focus) view.focus();
		publish();
	}
	function syncText() {
		if (!view || !editing) return;
		const content =
			editing === "notes" ? slide().notes : selectedObject()?.html;
		if (content == null) {
			endEditing();
			return;
		}
		const doc = createDocument(slideTextUnits(content, "pt", "px"));
		if (!view.state.doc.eq(doc))
			view.updateState(
				view.state.apply(
					view.state.tr
						.replaceWith(0, view.state.doc.content.size, doc.content)
						.setMeta("addToHistory", false),
				),
			);
	}
	function readState(): EditorState {
		const object = selectedObject(),
			enabled = usable(),
			text =
				enabled &&
				(editing === "notes" ||
					(!!object && ["text", "shape"].includes(object.kind)));
		const format = currentFormat();
		const canObject = enabled && !!object && object.kind !== "locked";
		return {
			revision,
			dirty: content.isDirty(history.value),
			readOnly,
			busy,
			fontSize: text ? format.size : null,
			selection: {
				kind:
					editing === "notes"
						? "notes"
						: selected === "slide"
							? "slide"
							: view
								? "text"
								: object
									? "object"
									: "slide",
				id: selected || slide().id,
			},
			page: {
				index,
				count: history.value.slides.length,
				ids: history.value.slides.map((s) => s.id),
			},
			inputCapabilities: {
				text: !!view && enabled,
				keys:
					view && enabled
						? [
								"ArrowLeft",
								"ArrowRight",
								"Home",
								"End",
								"Backspace",
								"Delete",
								"Enter",
								"Tab",
								"Escape",
							]
						: [],
				clipboard: !!view && enabled,
			},
			capabilities: {
				...extraFormattingCapabilities(text, currentExtraStyle()),
				preview: { enabled: true },
				previous: { enabled: index > 0 },
				next: { enabled: index < history.value.slides.length - 1 },
				"go-to": { enabled: true },
				"zoom-in": { enabled: true },
				"zoom-out": { enabled: true },
				"fit-width": { enabled: true },
				find: { enabled: true },
				bold: {
					enabled: text,
					selected: format.bold,
				},
				italic: {
					enabled: text,
					selected: format.italic,
				},
				format: { enabled: text },
				"text-color": { enabled: text },
				"fill-color": { enabled: canObject && object?.kind !== "image" },
				text: { enabled },
				"insert-shape": { enabled },
				image: { enabled },
				"object-order": { enabled: canObject },
				"duplicate-object": { enabled: canObject },
				"object-geometry": { enabled: canObject },
				"add-slide": { enabled },
				"duplicate-slide": { enabled },
				"move-slide": { enabled: enabled && history.value.slides.length > 1 },
				"select-slide": { enabled },
				"speaker-notes": {
					enabled: !disposed && !busy,
					selected: notesOpen,
				},
				undo: { enabled: enabled && history.canUndo },
				redo: { enabled: enabled && history.canRedo },
				...(!readOnly &&
				!view &&
				((object && object.kind !== "locked") || selected === "slide")
					? {
							"delete-object": {
								enabled:
									enabled &&
									(selected !== "slide" || history.value.slides.length > 1),
							},
						}
					: {}),
			},
		};
	}
	const capture = async (): Promise<EditorSelection> => ({
		revision,
		value: {
			surface,
			slide: slide().id,
			selected,
			editing,
			textSelection: view?.state.selection.toJSON(),
			anchor: view?.state.selection.anchor,
			head: view?.state.selection.head,
			size: state.fontSize,
			color: currentFormat().color,
			...currentExtraStyle(),
			fill: selectedObject()?.fill,
			geometry: selectedObject(),
		},
	});
	function currentExtraStyle() {
		if (view) return slideExtraStyle(view);
		const object = selectedObject();
		if (!object) return {};
		const doc = createDocument(
			slideTextUnits(object.html || "<p></p>", "pt", "px"),
		);
		return slideExtraStyle({
			state: { doc, selection: new AllSelection(doc), storedMarks: null },
		});
	}
	function formatSelectedText(apply: (editor: EditorView) => unknown) {
		const wasEditing = !!view;
		const editor = selectedView();
		if (!editor) return;
		formatting = true;
		try {
			apply(editor);
		} finally {
			formatting = false;
			if (!wasEditing) endEditing();
			publish();
		}
	}
	function selectedView() {
		if (!view) {
			const object = selectedObject();
			const host = document.querySelector<HTMLElement>(
				`[data-text-host="${CSS.escape(object?.id || "")}"]`,
			);
			if (object && host) {
				beginText(object.id, host, undefined, false);
				const current = view as EditorView | undefined;
				current?.dispatch(
					current.state.tr.setSelection(new AllSelection(current.state.doc)),
				);
			}
		}
		return view;
	}
	async function restore(selection: EditorSelection) {
		const value = selection.value as {
			surface: number;
			slide: string;
			selected: string;
			textSelection?: unknown;
			anchor?: number;
			head?: number;
		};
		if (
			selection.revision !== revision ||
			value.surface !== surface ||
			value.slide !== slide().id ||
			value.selected !== selected
		)
			throw Error("The slide selection changed.");
		if (view && value.anchor != null && value.head != null)
			restoreSlideTextSelection(view, value);
	}
	const api: EditorSession = {
		ready: Promise.resolve(),
		getState: () => state,
		subscribe(fn) {
			listeners.add(fn);
			return () => listeners.delete(fn);
		},
		captureSelection: capture,
		restoreSelection: restore,
		async execute(action, value) {
			if (!state.capabilities[action]?.enabled) return;
			if (action === "preview") return presentationDeck(history.value);
			if (action === "previous") {
				await go(index - 1);
				return;
			}
			if (action === "next") {
				await go(index + 1);
				return;
			}
			if (action === "go-to") {
				await go(Number(value));
				return;
			}
			if (["zoom-in", "zoom-out", "fit-width"].includes(action)) {
				automaticFit = action === "fit-width";
				if (automaticFit) measureSlide?.(true);
				scale =
					action === "fit-width"
						? 1
						: Math.max(
								0.5,
								Math.min(3, scale + (action === "zoom-in" ? 0.25 : -0.25)),
							);
				publish();
				return;
			}
			if (action === "find") {
				const query = String(value).toLowerCase();
				for (let i = 0; i < history.value.slides.length; i++) {
					const object = history.value.slides[i].objects.find((object) =>
						new DOMParser()
							.parseFromString(object.html || "", "text/html")
							.body.textContent?.toLowerCase()
							.includes(query),
					);
					if (object) {
						await go(i);
						choose(object.id);
						return;
					}
				}
				throw Error("No matches found.");
			}
			if (action === "speaker-notes") {
				const before = surface,
					wasOpen = notesOpen;
				if (notesOpen && editing === "notes") {
					if (
						(view?.composing || endingComposition) &&
						!(await finishComposition())
					)
						return;
					if (
						disposed ||
						before !== surface ||
						wasOpen !== notesOpen ||
						!stageElement?.clientWidth
					)
						return;
					endEditing();
					selected = "";
					surface++;
				}
				notesOpen = !notesOpen;
				publish();
				return;
			}
			if (!usable()) return;
			if (action === "undo" || action === "redo") {
				gestureCancel?.();
				if (action === "undo" ? history.undo() : history.redo()) {
					revision++;
					index = Math.min(index, history.value.slides.length - 1);
					if (selected && !selectedObject() && selected !== "notes")
						selected = "";
					syncText();
					publish();
				}
				return;
			}
			if (action === "select-slide") {
				choose("slide");
				return;
			}
			if (action in extraFormattingTools) {
				formatSelectedText((editor) =>
					executeSlideFormatting(editor, action, value),
				);
				return;
			}
			if (["bold", "italic", "format", "text-color"].includes(action)) {
				formatSelectedText((editor) => {
					const { schema, selection } = editor.state;
					if (action === "bold" || action === "italic")
						toggleMark(schema.marks[action === "bold" ? "strong" : "em"])(
							editor.state,
							editor.dispatch,
						);
					else {
						const mark =
							action === "format"
								? schema.marks.fontsize.create({
										fontsize: String((value as { size: number }).size) + "px",
									})
								: schema.marks.forecolor.create({ color: String(value) });
						let tr = editor.state.tr;
						if (selection.empty) tr = tr.addStoredMark(mark);
						else tr = tr.addMark(selection.from, selection.to, mark);
						editor.dispatch(tr);
					}
				});
				return;
			}
			if (
				action === "text" ||
				action === "insert-shape" ||
				action === "image"
			) {
				const id = newSlideId(),
					object: SlideObject = {
						id,
						kind:
							action === "image"
								? "image"
								: action === "text"
									? "text"
									: "shape",
						left: history.value.size.width * 0.15,
						top: history.value.size.height * 0.2,
						width: action === "text" ? history.value.size.width * 0.5 : 180,
						height: action === "text" ? 80 : 120,
						rotate: 0,
						html:
							action === "text"
								? '<p><span style="font-size:24pt">Text</span></p>'
								: "<p></p>",
						shape:
							action === "insert-shape"
								? (value as SlideObject["shape"])
								: undefined,
						fill: action === "insert-shape" ? "#4472c4" : undefined,
						src: action === "image" ? String(value) : undefined,
					};
				if (action === "image") {
					const capturedRevision = revision,
						capturedSurface = surface;
					const image = new Image();
					await new Promise<void>((resolve, reject) => {
						image.onload = () => resolve();
						image.onerror = () =>
							reject(Error("The image could not be opened."));
						image.src = String(value);
					});
					if (
						disposed ||
						!usable() ||
						revision !== capturedRevision ||
						surface !== capturedSurface ||
						!document.documentElement.clientWidth ||
						!document.documentElement.clientHeight
					)
						return;
					object.height = (object.width * image.height) / image.width;
				}
				endEditing();
				selected = id;
				surface++;
				updateSlide({ ...slide(), objects: [...slide().objects, object] });
				return;
			}
			if (action === "fill-color") {
				const object = selectedObject();
				if (object && /^#[a-f\d]{6}$/i.test(String(value)))
					updateObject({ ...object, fill: String(value) });
				return;
			}
			if (action === "duplicate-object") {
				const current = selectedObject();
				if (!current || current.kind === "locked") return;
				endEditing();
				const copy = {
					...current,
					id: newSlideId(),
					left: current.left + 16,
					top: current.top + 16,
				};
				selected = copy.id;
				updateSlide({ ...slide(), objects: [...slide().objects, copy] });
				return;
			}
			if (action === "object-order") {
				const current = slide(),
					position = current.objects.findIndex((o) => o.id === selected);
				if (position < 0) return;
				const items = [...current.objects];
				const [object] = items.splice(position, 1);
				const destination =
					value === "front"
						? items.length
						: value === "back"
							? 0
							: Math.max(
									0,
									Math.min(
										items.length,
										position + (value === "forward" ? 1 : -1),
									),
								);
				items.splice(destination, 0, object);
				updateSlide({ ...current, objects: items });
				return;
			}
			if (action === "object-geometry") {
				const object = selectedObject();
				if (!object) return;
				const changes = Object.fromEntries(
					Object.entries(value as Record<string, unknown>).map(
						([key, value]) => [key, Number(value)],
					),
				);
				if (
					Object.values(changes).some((v) => !Number.isFinite(v)) ||
					(changes.width != null && changes.width < 1) ||
					(changes.height != null && changes.height < 1)
				)
					throw Error("Enter positive dimensions and a valid rotation.");
				updateObject({ ...object, ...changes });
				return;
			}
			if (action === "delete-object") {
				endEditing();
				const model = history.value;
				if (selected === "slide") {
					if (model.slides.length <= 1) return;
					const slides = model.slides.filter((_, i) => i !== index);
					index = Math.min(index, slides.length - 1);
					selected = "";
					surface++;
					update({ ...model, slides });
				} else {
					const object = selectedObject();
					if (!object || object.kind === "locked") return;
					const current = slide();
					selected = "";
					surface++;
					updateSlide({
						...current,
						objects: current.objects.filter((o) => o !== object),
					});
				}
				return;
			}
			if (action === "add-slide" || action === "duplicate-slide") {
				const current = slide(),
					model = history.value,
					id = newSlideId();
				const next: EditableSlide =
					action === "duplicate-slide"
						? { ...current, id }
						: {
								id,
								objects: [],
								notes: "",
								notesEditable: true,
								scene: {
									...current.scene,
									elements: [],
									layoutElements: [],
									note: "",
									fill: { type: "color", value: "#ffffff" },
								},
							};
				const slides = [...model.slides];
				const position =
					action === "add-slide" && value === "end" ? slides.length : index + 1;
				slides.splice(position, 0, next);
				endEditing();
				selected = "";
				index = position;
				surface++;
				update({ ...model, slides });
				return;
			}
			if (action === "move-slide" && Array.isArray(value)) {
				const order = value as string[],
					model = history.value,
					activeId = slide().id;
				if (
					order.length !== model.slides.length ||
					new Set(order).size !== order.length ||
					order.some((id) => !model.slides.some((s) => s.id === id))
				)
					throw Error("The slide order changed. Open Organize slides again.");
				if (order.every((id, i) => id === model.slides[i].id)) return;
				gestureCancel?.();
				endEditing();
				selected = "";
				surface++;
				index = order.indexOf(activeId);
				update({
					...model,
					slides: order.map((id) => model.slides.find((s) => s.id === id)!),
				});
				return;
			}
			if (action === "move-slide") {
				const target = Number(value);
				if (
					!Number.isInteger(target) ||
					target < 0 ||
					target >= history.value.slides.length ||
					target === index
				)
					return;
				const slides = [...history.value.slides],
					[current] = slides.splice(index, 1);
				slides.splice(target, 0, current);
				index = target;
				surface++;
				update({ ...history.value, slides });
			}
		},
		async input(input) {
			if (!usable() || !view) return;
			if (input.type === "text") {
				view.dispatch(view.state.tr.insertText(input.text));
				return;
			}
			if (input.type !== "key") return;
			const editor = view,
				{ state } = editor,
				key = input.key;
			if ((input.ctrlKey || input.metaKey) && key.toLowerCase() === "a") {
				editor.dispatch(state.tr.setSelection(new AllSelection(state.doc)));
				return;
			}
			const event = new KeyboardEvent("keydown", input);
			let handled = false;
			editor.someProp("handleKeyDown", (fn) => {
				if (fn(editor, event)) {
					handled = true;
					return true;
				}
			});
			if (handled) return;
			if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) {
				const direction = key === "ArrowLeft" ? -1 : 1;
				let next = state.selection.head;
				if (key === "Home") next = state.selection.$head.start();
				else if (key === "End") next = state.selection.$head.end();
				else
					next = Math.max(
						0,
						Math.min(state.doc.content.size, next + direction),
					);
				const selection = TextSelection.near(
					state.doc.resolve(next),
					direction,
				);
				editor.dispatch(
					state.tr.setSelection(
						input.shiftKey
							? TextSelection.create(
									state.doc,
									state.selection.anchor,
									selection.head,
								)
							: selection,
					),
				);
			}
		},
		async focus() {
			if (usable()) view?.focus();
		},
		async clipboard(action, selection, text) {
			await restore(selection);
			if (!view) return;
			const selectedText = view.state.doc.textBetween(
				view.state.selection.from,
				view.state.selection.to,
				"\n",
			);
			if (action === "copy") return selectedText;
			if (action === "cut") {
				view.dispatch(view.state.tr.deleteSelection());
				return selectedText;
			}
			if (action === "paste")
				view.dispatch(view.state.tr.insertText(text || ""));
			if (action === "selectall")
				view.dispatch(
					view.state.tr.setSelection(new AllSelection(view.state.doc)),
				);
		},
		async commit() {
			if (view?.composing) throw Error("Finish composing text before saving.");
			gestureCancel?.();
		},
		async captureRecovery() {
			return {
				version: 1,
				kind: "slides",
				dirty: content.isDirty(history.value),
				value: await durable({
					model: history.value,
					saved: content.saved,
					slide: slide().id,
					scale,
					automaticFit,
					notesOpen,
					left: lastScroll.left,
					top: lastScroll.top,
				}),
			};
		},
		async serialize(name, expected) {
			if (!/\.pptx$/i.test(name)) throw Error("Keep the .pptx extension.");
			if (!usable() || expected !== revision || view?.composing)
				throw Error("The presentation changed or is busy.");
			busy = true;
			publish();
			const model = history.value;
			try {
				await new Promise<void>((resolve) =>
					requestAnimationFrame(() => setTimeout(resolve, 0)),
				);
				const bytes = await savePresentation(source, model);
				if (disposed || expected !== revision)
					throw Error("The presentation changed while saving.");
				content.prepare(revision, model);
				return { revision, bytes };
			} finally {
				busy = false;
				publish();
			}
		},
		async setKeyboardVisible(visible) {
			keyboardVisible = visible;
			if (visible) revealCaret();
		},
		async acknowledgeSave(savedRevision) {
			content.acknowledge(savedRevision);
			publish();
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			lifetime.abort();
			cancelAnimationFrame(caretFrame);
			gestureCancel?.();
			endEditing();
			listeners.clear();
			root.unmount();
		},
	};
	const root = createRoot(document.getElementById("editor")!);
	function render() {
		if (!disposed) root.render(<Canvas />);
	}
	function Canvas() {
		const stage = useRef<HTMLDivElement>(null),
			surfaceRef = useRef<HTMLDivElement>(null);
		const [fit, setFit] = useState(1),
			[draft, setDraft] = useState<SlideObject>();
		const current = slide(),
			object = selectedObject(),
			deck = presentationDeck(history.value);
		const lastTap = useRef({ id: "", time: 0 });
		useEffect(() => {
			const el = stage.current!;
			stageElement = el;
			const fitSlide = slideFit(
				history.value.size.width,
				history.value.size.height,
			);
			const measure = (force = false) => {
				if (el.clientWidth > 32 && el.clientHeight > 32) {
					setFit(
						fitSlide(
							el.clientWidth,
							el.clientHeight,
							keyboardVisible,
							automaticFit,
							force,
						),
					);
					if (keyboardVisible) revealCaret();
				} else gestureCancel?.();
			};
			measureSlide = measure;
			measure();
			const restoreFrame = requestAnimationFrame(() => {
				if (recovered && !disposed) el.scrollTo(recovered.left, recovered.top);
			});
			const scrolled = () => {
				if (el.clientWidth && el.clientHeight)
					lastScroll = { left: el.scrollLeft, top: el.scrollTop };
				listeners.forEach((fn) => fn());
			};
			el.addEventListener("scroll", scrolled, { passive: true });
			const observer = new ResizeObserver(() => measure());
			observer.observe(el);
			return () => {
				observer.disconnect();
				cancelAnimationFrame(restoreFrame);
				el.removeEventListener("scroll", scrolled);
				stageElement = null;
				measureSlide = undefined;
			};
		}, []);
		useEffect(() => {
			const el = stage.current!;
			const removeObjectInteractions = installObjectHold(el, (target) => {
				const id = target.closest<HTMLElement>("[data-slide-object]")?.dataset
					.slideObject;
				if (id) void choose(id);
			});
			const removeTouch = installSlideTouch(el, {
				generation: () =>
					`${surface}:${revision}:${disposed}:${document.hidden}:${stageElement?.clientWidth}`,
				intent: (target) => {
					if (target.closest("button") || view?.dom.contains(target)) return;
					const hit = target.closest<HTMLElement>("[data-slide-object]");
					const id = hit?.dataset.slideObject;
					if (id && selected === id && !editing) return;
					return () => {
						const now = performance.now();
						choose(id || "");
						const object = id && slide().objects.find((o) => o.id === id);
						if (
							object &&
							["text", "shape"].includes(object.kind) &&
							lastTap.current.id === id &&
							now - lastTap.current.time < 350
						) {
							const container =
								hit?.querySelector<HTMLElement>("[data-text-host]");
							if (container) beginText(id!, container);
						}
						lastTap.current = { id: id || "", time: now };
					};
				},
			});
			const removePinch = installPinchZoom({
				viewport: el,
				surface: () => surfaceRef.current,
				getScale: () => scale,
				setScale: (value) => {
					gestureCancel?.();
					automaticFit = false;
					scale = value;
					publish();
				},
			});
			return () => {
				removeTouch();
				removeObjectInteractions();
				removePinch();
			};
		}, []);
		function startGesture(
			event: React.PointerEvent,
			selectedObject: SlideObject,
			corner?: string,
		) {
			if (!usable() || event.button !== 0) return;
			const canMove = selected === selectedObject.id;
			if (!canMove) {
				if (event.pointerType === "touch") return;
				choose(selectedObject.id);
			}
			if (editing === selectedObject.id && !corner) return;
			const el = event.currentTarget as HTMLElement,
				start = { x: event.clientX, y: event.clientY },
				original = selectedObject,
				units = fit * scale;
			let latest = original,
				moved = false,
				frame = 0,
				ended = false;
			const cancel = () => finish(false);
			const multi = (event: TouchEvent) => {
				if (event.touches.length > 1) cancel();
			};
			const finish = (commit: boolean) => {
				if (ended) return;
				ended = true;
				cancelAnimationFrame(frame);
				removeEventListener("pointermove", move);
				removeEventListener("pointerup", up);
				removeEventListener("pointercancel", cancel);
				removeEventListener("touchstart", multi, true);
				removeEventListener("blur", cancel);
				gestureCancel = undefined;
				setDraft(undefined);
				preview = undefined;
				if (commit && moved && canMove) updateObject(latest);
			};
			const move = (event: PointerEvent) => {
				if (event.pointerId !== eventPointer) return;
				const dx = (event.clientX - start.x) / units,
					dy = (event.clientY - start.y) / units;
				if (
					Math.hypot(event.clientX - start.x, event.clientY - start.y) < 10 &&
					!moved
				)
					return;
				moved = true;
				if (!canMove) return;
				event.preventDefault();
				if (!corner)
					latest = {
						...original,
						left: original.left + dx,
						top: original.top + dy,
					};
				else if (corner === "rotate") {
					const rect = surfaceRef.current!.getBoundingClientRect(),
						cx = rect.left + (original.left + original.width / 2) * units,
						cy = rect.top + (original.top + original.height / 2) * units;
					latest = {
						...original,
						rotate:
							(Math.atan2(event.clientY - cy, event.clientX - cx) * 180) /
								Math.PI +
							90,
					};
				} else {
					const signX = corner.includes("right") ? 1 : -1,
						signY = corner.includes("bottom") ? 1 : -1,
						angle = (original.rotate * Math.PI) / 180,
						localX = (dx * Math.cos(angle) + dy * Math.sin(angle)) * signX,
						localY = (-dx * Math.sin(angle) + dy * Math.cos(angle)) * signY;
					latest = resizeSlideObject(
						original,
						localX,
						localY,
						signX,
						signY,
						event.shiftKey,
					);
				}
				if (!frame)
					frame = requestAnimationFrame(() => {
						frame = 0;
						preview = latest;
						setDraft(latest);
					});
			};
			const up = (event: PointerEvent) => {
				if (event.pointerId !== eventPointer) return;
				const tap = !moved && !corner;
				finish(true);
				if (tap) {
					const now = performance.now();
					if (
						lastTap.current.id === original.id &&
						now - lastTap.current.time < 350 &&
						["text", "shape"].includes(original.kind)
					) {
						const host = el.querySelector<HTMLElement>("[data-text-host]");
						if (host)
							beginText(original.id, host, {
								x: event.clientX,
								y: event.clientY,
							});
					}
					lastTap.current = { id: original.id, time: now };
				}
			};
			const eventPointer = event.pointerId;
			gestureCancel = cancel;
			addEventListener("pointermove", move, { passive: false });
			addEventListener("pointerup", up);
			addEventListener("pointercancel", cancel);
			addEventListener("touchstart", multi, true);
			addEventListener("blur", cancel);
			el.setPointerCapture(event.pointerId);
		}
		const objects = draft
			? current.objects.map((o) => (o.id === draft.id ? draft : o))
			: current.objects;
		let display = draft
			? presentationDeck({
					...history.value,
					slides: history.value.slides.map((s, i) =>
						i === index ? { ...s, objects } : s,
					),
				}).slides[index]
			: deck.slides[index];
		if (editing && editing !== "notes")
			display = {
				...display,
				elements: display.elements.map((element, i) =>
					objects[i]?.id === editing && "content" in element
						? { ...element, content: "" }
						: element,
				),
			};
		const control = draft || object;
		return (
			<div className="slide-workspace">
				<div
					className="slide-stage"
					ref={stage}
					onPointerDown={(event) => {
						if (
							event.pointerType !== "touch" &&
							(event.target === event.currentTarget ||
								event.target === surfaceRef.current)
						)
							choose("");
					}}
				>
					<div
						className="slide-viewport"
						ref={surfaceRef}
						style={{
							width: history.value.size.width * fit * scale,
							height: history.value.size.height * fit * scale,
						}}
					>
						<div className="slide-static" style={{ pointerEvents: "none" }}>
							<SlideScene
								slide={display}
								{...history.value.size}
								scale={fit * scale}
							/>
						</div>
						{objects
							.filter((o) => o.kind !== "locked")
							.map((o) => (
								<div
									key={o.id}
									className="slide-object-hit"
									data-slide-object={o.id}
									style={{
										left: o.left * fit * scale,
										top: o.top * fit * scale,
										width: o.width * fit * scale,
										height: o.height * fit * scale,
										transform: `rotate(${o.rotate}deg)`,
										touchAction:
											selected === o.id && editing !== o.id
												? "none"
												: "pan-x pan-y",
									}}
									onPointerDown={(event) => {
										event.stopPropagation();
										startGesture(event, o);
									}}
								>
									<div
										data-text-host={o.id}
										className="slide-text-input"
										style={{
											width: o.width,
											height: o.height,
											transform: `scale(${fit * scale})`,
											visibility: editing === o.id ? "visible" : "hidden",
										}}
									/>
								</div>
							))}
						{control && control.kind !== "locked" && editing !== control.id && (
							<div
								className="slide-object-outline"
								style={{
									left: control.left * fit * scale,
									top: control.top * fit * scale,
									width: control.width * fit * scale,
									height: control.height * fit * scale,
									transform: `rotate(${control.rotate}deg)`,
								}}
							>
								{[
									"left-top",
									"right-top",
									"left-bottom",
									"right-bottom",
									"rotate",
								].map((corner) => (
									<button
										key={corner}
										aria-label={
											corner === "rotate" ? "Rotate object" : `Resize ${corner}`
										}
										className={`slide-handle ${corner}`}
										onPointerDown={(event) => {
											event.stopPropagation();
											event.preventDefault();
											startGesture(event, control, corner);
										}}
									>
										<PptistHandle corner={corner} />
									</button>
								))}
							</div>
						)}
					</div>
				</div>
				<SpeakerNotes
					open={notesOpen}
					index={index}
					html={
						notesOpen && editing !== "notes"
							? slideTextUnits(current.notes, "pt", "px")
							: ""
					}
					editable={!readOnly && current.notesEditable}
					editing={editing === "notes"}
					disabled={busy}
					onClose={() => void api.execute("speaker-notes")}
					onActivate={(element, point) => beginText("notes", element, point)}
				/>
				<OfficeSlideThumbnails
					deck={deck}
					ids={history.value.slides.map((slide) => slide.id)}
					index={index}
					onSelect={go}
					disabled={busy}
					editable={!readOnly}
					onDragReady={input.haptic}
					onAction={async (action, value) => {
						if (action === "delete-slide") {
							if (history.value.slides.length <= 1) return;
							selected = "slide";
							publish();
							await api.execute("delete-object");
						} else await api.execute(action as ActionId, value);
					}}
				/>
			</div>
		);
	}
	state = readState();
	render();
	return api;
}
function PptistHandle({ corner }: { corner: string }) {
	const mount = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const app = createApp(ResizeHandler, { type: corner, rotate: 0 });
		app.mount(mount.current!);
		return () => app.unmount();
	}, [corner]);
	return <span ref={mount} />;
}
serve(openSlides);
