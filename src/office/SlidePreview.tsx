import FileWandSlidePlayer from "./OfficeSlidePlayer";
import { useHost } from "host/WorkspaceContext";
import { useActions } from "host/actions";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { readSlideDeck, type SlideDeck } from "./slideDeck";
import { SlideScene } from "./SlideScene";
import { SpeakerNotes } from "./SpeakerNotes";
import { toolbar } from "../host/toolbar";
import { slideFit } from "../engines/runtime/slideViewport";
import { installPinchZoom } from "../viewport/pinch";
import ToolIconButton from "../components/ToolIconButton";
import Icon from "../components/Icon";

export function openSlideshow(
	host: ReturnType<typeof useHost>,
	deck: SlideDeck,
	start: number,
	onClose?: () => void,
) {
	return host.openPage?.(
		host.input.name,
		(shadow, close) => {
			const mount = document.createElement("div");
			mount.className = "slide-player-root";
			shadow.append(mount);
			const root = createRoot(mount);
			root.render(
				<SlidePlayer
					deck={deck}
					start={start}
					close={close}
					onError={(error) => void host.dialogs.error(error)}
				/>,
			);
			return () => {
				root.unmount();
				mount.remove();
				onClose?.();
			};
		},
		{ fullBleed: true },
	);
}
export default function SlidePreview({
	bytes,
	active = true,
}: {
	bytes: ArrayBuffer;
	active?: boolean;
}) {
	const host = useHost();
	const [deck, setDeck] = useState<SlideDeck>();
	const [rendered, setRendered] = useState<ArrayBuffer>();
	const [index, setIndex] = useState(0);
	const [scale, setScale] = useState(1);
	const [notesOpen, setNotesOpen] = useState(false);
	const toggleNotes = () => {
		if (host.isActive() && latest.current.active) setNotesOpen((open) => !open);
	};
	const [fit, setFit] = useState(1);
	const viewport = useRef<HTMLDivElement>(null),
		canvas = useRef<HTMLDivElement>(null);
	const latest = useRef({ deck, index, active });
	latest.current = { deck, index, active };
	const player = useRef<(() => void) | undefined>(undefined);
	const zoom = useRef(1);
	const ready = rendered === bytes;
	const measureFit = useMemo(
		() => slideFit(deck?.size.width || 960, deck?.size.height || 540),
		[deck?.size.width, deck?.size.height],
	);
	function setZoom(value: number) {
		zoom.current = Math.max(0.5, Math.min(3, value));
		setScale(zoom.current);
	}
	function goTo(value: number) {
		if (!deck) return;
		setIndex(Math.max(0, Math.min(deck.slides.length - 1, value)));
		setZoom(1);
	}
	useEffect(() => {
		let alive = true;
		void readSlideDeck(bytes)
			.then((result) => {
				if (alive) {
					setDeck(result);
					setRendered(bytes);
					setIndex((index) => Math.min(index, result.slides.length - 1));
				}
			})
			.catch((error) => {
				if (alive) void host.dialogs.error(error);
			});
		return () => {
			alive = false;
		};
	}, [bytes, host]);
	useEffect(() => {
		if (!active || !deck || !viewport.current) return;
		const el = viewport.current;
		const measure = () => {
			if (el.clientWidth > 32 && el.clientHeight > 32)
				setFit(measureFit(el.clientWidth, el.clientHeight, false));
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		return () => observer.disconnect();
	}, [active, ready, measureFit]);
	useEffect(() => {
		if (!active || !ready || !viewport.current) return;
		return installPinchZoom({
			viewport: viewport.current,
			surface: () => canvas.current,
			getScale: () => zoom.current,
			setScale: setZoom,
		});
	}, [active, ready]);
	useEffect(() => {
		if (!ready || !active) return;
		const cleanup = host.registerRun?.(() => {
			const current = latest.current;
			if (
				!host.isActive() ||
				!current.active ||
				!current.deck ||
				player.current
			)
				return;
			player.current = openSlideshow(host, current.deck, current.index, () => {
				player.current = undefined;
			});
		});
		return () => {
			cleanup?.();
			player.current?.();
			player.current = undefined;
		};
	}, [host, ready, active]);
	useActions(
		{
			previous: () => goTo(index - 1),
			next: () => goTo(index + 1),
			"go-to": async () => {
				const current = deck;
				if (!current) return;
				const answer = await host.dialogs.prompt(
					`Slide (1–${current.slides.length})`,
					String(index + 1),
					"number",
				);
				if (
					answer === null ||
					!host.isActive() ||
					latest.current.deck !== current
				)
					return;
				const n = Number(answer);
				if (!Number.isInteger(n) || n < 1 || n > current.slides.length)
					throw Error("Enter a valid slide number.");
				goTo(n - 1);
			},
			"zoom-in": () => setZoom(zoom.current + 0.25),
			"zoom-out": () => setZoom(zoom.current - 0.25),
			"fit-width": () => setZoom(1),
			"speaker-notes": toggleNotes,
		},
		toolbar({ "speaker-notes": { pressed: notesOpen, expanded: notesOpen } }),
		active && ready,
	);
	return (
		<div className="slide-workspace">
			{!ready && (
				<div className="preview-progress" role="status">
					<span className="spinner" />
					Rendering presentation…
				</div>
			)}
			<div className="slide-stage" ref={viewport}>
				{deck && (
					<div
						ref={canvas}
						className="slide-viewport"
						role="region"
						aria-label={`Slide ${index + 1}`}
						style={{
							width: deck.size.width * fit * scale,
							height: deck.size.height * fit * scale,
						}}
					>
						<SlideScene
							slide={deck.slides[index]}
							{...deck.size}
							scale={fit * scale}
						/>
					</div>
				)}
			</div>
			{deck && (
				<>
					<SpeakerNotes
						open={notesOpen}
						index={index}
						html={deck.slides[index].note || ""}
						onClose={toggleNotes}
					/>
					<SlideThumbnails deck={deck} index={index} onSelect={goTo} />
				</>
			)}
		</div>
	);
}
export function SlideThumbnails({
	deck,
	index,
	onSelect,
}: {
	deck: SlideDeck;
	index: number;
	onSelect: (index: number) => void;
}) {
	const selected = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		selected.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [index]);
	return (
		<div
			className="slide-thumbnails"
			role="tablist"
			aria-label="Slides"
			onKeyDown={(event) => {
				if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
					return;
				event.preventDefault();
				const next =
					event.key === "Home"
						? 0
						: event.key === "End"
							? deck.slides.length - 1
							: Math.max(
									0,
									Math.min(
										deck.slides.length - 1,
										index + (event.key === "ArrowLeft" ? -1 : 1),
									),
								);
				onSelect(next);
				requestAnimationFrame(() => selected.current?.focus());
			}}
		>
			{deck.slides.map((slide, i) => (
				<button
					key={i}
					type="button"
					role="tab"
					aria-label={`Slide ${i + 1}`}
					aria-selected={index === i}
					tabIndex={index === i ? 0 : -1}
					ref={index === i ? selected : undefined}
					onClick={() => onSelect(i)}
				>
					<span
						className="slide-thumbnail-canvas"
						style={{
							width: 104,
							height: (104 * deck.size.height) / deck.size.width,
						}}
					>
						<ThumbnailScene
							slide={slide}
							{...deck.size}
							selected={index === i}
						/>
					</span>
					<span>{i + 1}</span>
				</button>
			))}
		</div>
	);
}
export function ThumbnailScene({
	slide,
	width,
	height,
	selected,
}: {
	slide: SlideDeck["slides"][number];
	width: number;
	height: number;
	selected: boolean;
}) {
	const target = useRef<HTMLSpanElement>(null);
	const [visible, setVisible] = useState(selected);
	useEffect(() => {
		if (typeof IntersectionObserver === "undefined") {
			setVisible(true);
			return;
		}
		const observer = new IntersectionObserver(
			([entry]) => setVisible(entry.isIntersecting),
			{ rootMargin: "150px" },
		);
		observer.observe(target.current!);
		return () => observer.disconnect();
	}, []);
	return (
		<span ref={target} style={{ position: "absolute", inset: 0 }}>
			{(selected || visible) && (
				<SlideScene
					slide={slide}
					width={width}
					height={height}
					scale={104 / width}
				/>
			)}
		</span>
	);
}

export const SlidePlayer = FileWandSlidePlayer;
