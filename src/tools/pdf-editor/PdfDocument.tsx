import { useState } from "react";
import { Loading, Message } from "../../App";
import PdfWorkspace from "./PdfWorkspace";
import usePdfSession from "./usePdfSession";
export default function PdfDocument({ file }: { file: File }) {
	const pdf = usePdfSession(file);
	const [currentPageId, setCurrentPageId] = useState(pdf.recoveryView.page);
	if (pdf.error) return <Message text={pdf.error} />;
	if (!pdf.loaded) return <Loading />;
	return (
		<PdfWorkspace
			pdf={pdf}
			currentPageId={currentPageId || pdf.session.pages[0]?.id || ""}
			onCurrentPageId={setCurrentPageId}
		/>
	);
}
