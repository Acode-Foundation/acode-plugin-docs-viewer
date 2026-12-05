import { useEffect, useRef, type DependencyList } from "react";
import { useHost } from "../host/WorkspaceContext";
import type { RecoveryPayload } from "./store";
import type { WorkspaceHost } from "../host/types";
import type { EditorSession } from "../engines/types";

export function recoveryValue<T>(
	payload: RecoveryPayload | undefined,
	kind: string,
): T | undefined {
	if (!payload) return;
	if (payload.version !== 1 || payload.kind !== kind)
		throw Error(
			"This draft needs its original Docs editor version. Recovery data has been kept; do not discard this tab.",
		);
	return payload.value as T;
}
export function useRecovery<T>(
	kind: string,
	capture: () => T | Promise<T>,
	dependencies: DependencyList,
	ready = true,
	dirty?: boolean,
) {
	const host = useHost(),
		latest = useRef(capture);
	latest.current = capture;
	const currentDirty = useRef(dirty);
	currentDirty.current = dirty;
	useEffect(() => {
		if (!ready) return;
		return host.registerRecovery?.(async () => ({
			version: 1,
			kind,
			dirty: currentDirty.current,
			value: await latest.current(),
		}));
	}, [host, kind, ready]);
	useEffect(() => {
		if (ready) host.recoveryChanged?.();
	}, [host, ready, ...dependencies]);
}
export function connectRecovery(session: EditorSession, host: WorkspaceHost) {
	const remove = host.registerRecovery?.(() => session.captureRecovery!());
	const unsubscribe = session.subscribe(() => host.recoveryChanged?.());
	host.recoveryChanged?.();
	return () => {
		unsubscribe();
		remove?.();
	};
}
