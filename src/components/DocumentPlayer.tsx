import { type ReactNode, useEffect, useRef, useState } from "react";
import ToolIconButton from "./ToolIconButton";
import useDocumentPlayerViewport from "./useDocumentPlayerViewport";

interface DocumentPlayerProps {
	count: number;
	start: number;
	width: number;
	height: number;
	renderPage: (index: number, scale: number) => ReactNode;
	onClose: () => void;
}

export default function DocumentPlayer({
	count,
	start,
	width,
	height,
	renderPage,
	onClose,
}: DocumentPlayerProps) {
	const [index, setIndex] = useState(Math.max(0, Math.min(count - 1, start)));
	const [playing, setPlaying] = useState(false);
	const [visible, setVisible] = useState(true);
	const { player, size, fullscreen, toggleFullscreen } =
		useDocumentPlayerViewport();
	const controls = useRef<HTMLDivElement>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const touch = useRef<{ x: number; y: number } | undefined>(undefined);
	const scale = Math.min(size.width / width, size.height / height);

	useEffect(() => () => clearTimeout(timer.current), []);

	useEffect(() => {
		if (!playing) return;
		if (index === count - 1) {
			setPlaying(false);
			return;
		}
		const advance = setTimeout(
			() => setIndex((value) => Math.min(value + 1, count - 1)),
			5000,
		);
		return () => clearTimeout(advance);
	}, [playing, index, count]);

	return (
		<section
			className="document-player"
			ref={player}
			tabIndex={-1}
			aria-label="Presentation player"
			onPointerMove={reveal}
			onPointerDown={reveal}
			onFocusCapture={reveal}
			onKeyDown={(event) => {
				if (event.key === "Escape") {
					event.preventDefault();
					onClose();
					return;
				}
				if ((event.target as HTMLElement).closest?.("button, input")) return;
				if (event.key === " ") {
					event.preventDefault();
					togglePlayback();
				} else if (
					["ArrowRight", "ArrowDown", "PageDown"].includes(event.key)
				) {
					event.preventDefault();
					go(index + 1);
				} else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) {
					event.preventDefault();
					go(index - 1);
				} else if (event.key === "Home") {
					event.preventDefault();
					go(0);
				} else if (event.key === "End") {
					event.preventDefault();
					go(count - 1);
				}
				reveal();
			}}
		>
			<div
				className="document-player__stage"
				onTouchStart={(event) => {
					touch.current =
						event.touches.length === 1
							? { x: event.touches[0].clientX, y: event.touches[0].clientY }
							: undefined;
				}}
				onTouchCancel={() => {
					touch.current = undefined;
				}}
				onTouchEnd={(event) => {
					const origin = touch.current;
					touch.current = undefined;
					const end = event.changedTouches[0];
					if (
						origin &&
						end &&
						Math.abs(end.clientX - origin.x) > 45 &&
						Math.abs(end.clientX - origin.x) >
							Math.abs(end.clientY - origin.y) * 1.5
					)
						go(index + (end.clientX < origin.x ? 1 : -1));
				}}
			>
				<div
					style={{
						position: "relative",
						width: width * scale,
						height: height * scale,
					}}
				>
					{renderPage(index, scale)}
				</div>
			</div>
			<div
				className="document-player__controls"
				data-visible={visible || undefined}
				ref={controls}
				onFocusCapture={reveal}
			>
				<input
					className="document-player__seek"
					type="range"
					aria-label="Slide position"
					min={1}
					max={count}
					value={index + 1}
					onChange={(event) => go(Number(event.currentTarget.value) - 1)}
				/>
				<div className="document-player__buttons">
					<ToolIconButton
						icon={playing ? "pause" : "play"}
						label={playing ? "Pause presentation" : "Play presentation"}
						onClick={togglePlayback}
					/>
					<ToolIconButton
						icon="chevron-left"
						label="Previous slide"
						disabled={index === 0}
						onClick={() => go(index - 1)}
					/>
					<ToolIconButton
						icon="chevron-right"
						label="Next slide"
						disabled={index === count - 1}
						onClick={() => go(index + 1)}
					/>
					<span className="document-player__position" role="status">
						{index + 1} / {count}
					</span>
					<ToolIconButton
						icon="fullscreen"
						label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
						onClick={toggleFullscreen}
					/>
					<ToolIconButton
						icon="close"
						label="End presentation"
						onClick={onClose}
					/>
				</div>
			</div>
		</section>
	);

	function togglePlayback() {
		if (!playing && index === count - 1) setIndex(0);
		setPlaying((value) => !value);
	}
	function go(value: number) {
		setPlaying(false);
		setIndex(Math.max(0, Math.min(count - 1, value)));
		reveal();
	}
	function reveal() {
		setVisible(true);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => {
			const root = player.current?.getRootNode() as
				| Document
				| ShadowRoot
				| undefined;
			if (!controls.current?.contains(root?.activeElement ?? null))
				setVisible(false);
		}, 3000);
	}
}
