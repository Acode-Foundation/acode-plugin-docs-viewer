import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useHost, WorkspaceContext } from "./WorkspaceContext";

export default function NativeDialog({
	title,
	open,
	children,
	onClose,
	onSubmit,
}: {
	title: string;
	open: boolean;
	children: ReactNode;
	onClose(): void;
	onSubmit?: () => boolean | void;
}) {
	const host = useHost();
	const latest = useRef({ onClose, onSubmit });
	latest.current = { onClose, onSubmit };
	const [root, setRoot] = useState<ShadowRoot>();
	useEffect(() => {
		if (!open) return;
		return host.dialogs.box(
			title,
			setRoot,
			() => {
				setRoot(undefined);
				latest.current.onClose();
			},
			onSubmit ? () => latest.current.onSubmit?.() : undefined,
		);
	}, [host, open, title, !!onSubmit]);
	const context = useMemo(
		() => (root ? { ...host, root } : host),
		[host, root],
	);
	useEffect(() => {
		if (root)
			root.querySelector<HTMLElement>("[data-dialog-autofocus]")?.focus();
	}, [root]);
	if (!open || !root) return null;
	return createPortal(
		<WorkspaceContext value={context}>
			<div className="docs-dialog-content">{children}</div>
		</WorkspaceContext>,
		root,
	);
}
