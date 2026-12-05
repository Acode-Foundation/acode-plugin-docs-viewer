import { useEffect, useRef } from "react";
import NativeDialog from "host/NativeDialog";

export default function SignatureDialog({
	initialColor,
	open,
	onClose,
	onCreate,
}: {
	initialColor: `#${string}`;
	open: boolean;
	onClose(): void;
	onCreate(image: string, color: `#${string}`): void;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const drawing = useRef(false);
	const hasInk = useRef(false);
	useEffect(() => {
		hasInk.current = false;
		drawing.current = false;
	}, [open]);
	return (
		<NativeDialog
			title="Draw signature"
			open={open}
			onClose={onClose}
			onSubmit={() => {
				if (!canvas.current || !hasInk.current) return false;
				onCreate(canvas.current.toDataURL("image/png"), initialColor);
			}}
		>
			<div className="signature-dialog">
				<canvas
					ref={canvas}
					width={640}
					height={180}
					aria-label="Draw signature"
					onPointerDown={(event) => {
						drawing.current = true;
						hasInk.current = true;
						event.currentTarget.setPointerCapture(event.pointerId);
						drawPoint(event, true, initialColor);
					}}
					onPointerMove={(event) => {
						if (drawing.current) drawPoint(event, false, initialColor);
					}}
					onPointerUp={() => {
						drawing.current = false;
					}}
					onPointerCancel={() => {
						drawing.current = false;
					}}
				/>
				<button
					onClick={() => {
						const context = canvas.current?.getContext("2d");
						if (context) context.clearRect(0, 0, 640, 180);
						hasInk.current = false;
					}}
				>
					Clear signature
				</button>
			</div>
		</NativeDialog>
	);
}

function drawPoint(
	event: React.PointerEvent<HTMLCanvasElement>,
	start: boolean,
	color: string,
) {
	const target = event.currentTarget;
	const context = target.getContext("2d");
	if (!context) return;
	const bounds = target.getBoundingClientRect();
	const x = ((event.clientX - bounds.left) / bounds.width) * target.width;
	const y = ((event.clientY - bounds.top) / bounds.height) * target.height;
	context.strokeStyle = color;
	context.lineCap = "round";
	context.lineJoin = "round";
	context.lineWidth = 6;
	if (start) context.beginPath();
	context.lineTo(x, y);
	context.stroke();
}

export function createTypedSignature(text: string, color: string) {
	if (!text.trim()) return undefined;
	const target = window.document.createElement("canvas");
	target.width = 640;
	target.height = 180;
	const context = target.getContext("2d");
	if (!context) return undefined;
	context.fillStyle = color;
	context.font = "italic 72px cursive";
	context.textAlign = "center";
	context.textBaseline = "middle";
	context.fillText(text.trim(), target.width / 2, target.height / 2, 600);
	return target.toDataURL("image/png");
}
