import { createContext, useContext } from "react";
import type { WorkspaceHost } from "./types";
export const WorkspaceContext = createContext<WorkspaceHost | null>(null);
export function useHost() {
	const host = useContext(WorkspaceContext);
	if (!host) throw Error("Document host is missing.");
	return host;
}
