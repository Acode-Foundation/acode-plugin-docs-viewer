import { useEffect, useState } from "react";
import SlidePreview from "./SlidePreview";
import Spreadsheet from "./Spreadsheet";
import { Loading, Message } from "../App";
export default function ReadonlyOffice({
	file,
	kind,
}: {
	file: File;
	kind: "slides" | "sheets";
}) {
	const [bytes, setBytes] = useState<ArrayBuffer>(),
		[error, setError] = useState("");
	useEffect(() => {
		if (kind !== "slides") return;
		let alive = true;
		void file
			.arrayBuffer()
			.then((bytes) => {
				if (alive) setBytes(bytes);
			})
			.catch((error) => {
				if (alive) setError(String(error.message || error));
			});
		return () => {
			alive = false;
		};
	}, [file, kind]);
	if (kind === "sheets") return <Spreadsheet file={file} forceReadOnly />;
	return error ? (
		<Message text={error} />
	) : bytes ? (
		<SlidePreview bytes={bytes} />
	) : (
		<Loading />
	);
}
