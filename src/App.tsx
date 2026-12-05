import "./stylesheets";
import {
	Component,
	lazy,
	Suspense,
	useEffect,
	useState,
	type ReactNode,
} from "react";
import { useHost } from "./host/WorkspaceContext";
import { compatibilityMessage, extension } from "./host/compatibility";
import Icon from "./components/Icon";
import DocumentToolbar from "./components/DocumentToolbar";
const PdfDocument = lazy(() => import("./tools/pdf-editor/PdfDocument"));
const OfficeDocument = lazy(() => import("./office/OfficeDocument"));
export default function App() {
	const host = useHost();
	const [file, setFile] = useState<File>();
	const [error, setError] = useState("");
	useEffect(() => {
		let cancelled = false;
		host
			.read()
			.then((file) => {
				if (!cancelled) setFile(file);
			})
			.catch((error) => {
				if (!cancelled) setError(String(error.message || error));
			});
		return () => {
			cancelled = true;
		};
	}, [host]);
	const pdf = file && extension(file.name) === "pdf";
	const unsupported = compatibilityMessage(pdf ? "pdf" : "base");
	return (
		<div className="docs-app">
			<ErrorBoundary
				onError={(error) => {
					if (host.recovery) void host.dialogs.error(error);
				}}
			>
				<DocumentToolbar />
				<Suspense fallback={<Loading />}>
					{error ? (
						<Message text={error} />
					) : unsupported ? (
						<Message text={unsupported} />
					) : !file ? (
						<Loading />
					) : pdf ? (
						<PdfDocument file={file} />
					) : (
						<OfficeDocument file={file} />
					)}
				</Suspense>
			</ErrorBoundary>
		</div>
	);
}
export function Loading() {
	return (
		<div className="docs-state" role="status">
			<span className="spinner" />
			Opening document…
		</div>
	);
}
export function Message({ text }: { text: string }) {
	return (
		<div className="docs-state" role="alert">
			<Icon name="info" size={34} />
			<h2>Unable to open this document</h2>
			<p>{text}</p>
		</div>
	);
}
class ErrorBoundary extends Component<
	{ children: ReactNode; onError?(error: Error): void },
	{ error: string }
> {
	state = { error: "" };
	componentDidCatch(error: Error) {
		this.props.onError?.(error);
	}
	static getDerivedStateFromError(error: Error) {
		return { error: error.message };
	}
	render() {
		return this.state.error ? (
			<Message text={this.state.error} />
		) : (
			this.props.children
		);
	}
}
