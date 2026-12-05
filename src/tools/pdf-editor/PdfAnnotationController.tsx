import type { ButtonHTMLAttributes, ReactNode } from "react";

interface PdfAnnotationControllerProps extends ButtonHTMLAttributes<HTMLButtonElement> {
	children: ReactNode;
	resizable: boolean;
	selected: boolean;
}

export default function PdfAnnotationController({
	children,
	className,
	resizable,
	selected,
	...props
}: PdfAnnotationControllerProps) {
	return (
		<button
			{...props}
			type="button"
			data-pdf-annotation
			className={`pdf-annotations__controller ${selected ? "pdf-annotations__controller--selected" : ""} ${className ?? ""}`}
		>
			{children}
			{resizable ? (
				<i
					className="pdf-annotations__resize-handle"
					data-resize
					aria-hidden="true"
				/>
			) : null}
		</button>
	);
}
