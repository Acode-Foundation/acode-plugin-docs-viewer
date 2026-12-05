// Every workspace stylesheet, in cascade order. Webpack merges all CSS into one
// styles.css, so importing it from one place keeps the order identical in every
// lazy chunk. Components must not import their own stylesheets: add new ones here.
import "./office/office.scss";
import "./office/sheetEditing/sheets.scss";
import "./styles.scss";
import "./components/DocumentToolbar.scss";
import "./components/ToolHint.scss";
import "./components/ToolIconButton.scss";
import "./components/ToolToolbar.scss";
import "./tools/pdf-editor/PdfWorkspace.scss";
import "./tools/pdf-editor/PdfPageOrganizer.scss";
import "./tools/pdf-editor/PdfPageOrganizerTile.scss";
import "./tools/pdf-editor/PdfThumbnail.scss";
import "./tools/pdf-editor/PdfViewer.scss";
import "pdfjs-dist/web/pdf_viewer.css";
import "./tools/pdf-editor/PdfPage.scss";
import "./tools/pdf-editor/SignatureDialog.scss";
import "./components/DocumentPlayer.scss";
import "./engines/editor.scss";
import "./office/SlideOrganizer.scss";
