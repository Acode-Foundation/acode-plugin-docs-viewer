# Docs Workspace

Open, annotate, and edit documents in Acode tabs. Everything runs on your device, without an account, uploads, or a document server.

## Get started

1. Install the Docs Workspace ZIP from Acode’s Plugins page.
2. Open a document from Acode’s file browser, or run **Docs: Open document** in the command palette.
3. Use the document toolbar above the document. Swipe the row sideways to reach more tools. Search for **Docs:** in Acode’s command palette for additional actions.

PDFs use a red PDF icon, spreadsheets a green grid, Word files a blue text document and presentations an orange screen in tabs and file lists. The document toolbar stays at the top while you work. Tools appear as icons, grouped by purpose; swipe the row sideways when it fades at an edge. Tapping a tool briefly shows a hint with its name and what it does. On updated Acode versions, hold an icon to see its name; releasing a hold does not activate it. Screen readers also announce tool names. Selected tools are highlighted and unavailable tools are dimmed. Pinch with two fingers to zoom and pan; swipe to scroll through pages and slides. Use Ctrl/Cmd+F or **Docs: Find** to search; there is no duplicate search icon in the document toolbar. Page-navigation and zoom buttons are absent. Documents fit when opened; **Docs: Fit width** or Ctrl/Cmd+0 restores the view (normal cell size for spreadsheets). On compatible Acode versions, standard quicktools appear below directly editable Word and PowerPoint documents, with your existing items, order and app settings unchanged. Use them for text input, selection, navigation, paste, Undo/Redo, Find and Save. In Word, Copy line and Move line operate on whole paragraphs, including selected paragraphs; they stay within a table cell or document section. Unavailable quicktool operations are disabled. Quicktools stay hidden for loading or read-only documents, PDFs and spreadsheets. With a keyboard, Tab enters the document toolbar, arrow keys move between tools, and Enter activates one. All **Docs:** commands stay in the palette and act when available in the active tab. Use **Docs: New PDF** to create an A4 or US Letter document.

## Supported documents

| Format     | Features                                                                                                                      |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| PDF        | View, find, zoom, highlight, draw, add text, signatures and images; reorder, rotate, add and delete pages                     |
| DOCX       | Direct page editing for supported documents: paragraphs, text formatting and alignment, lists, tables, images and page breaks |
| DOTX       | Page preview, existing text editing, formatting and comments on main-document text                                            |
| PPTX       | Direct text and object editing for supported slides, slide thumbnails, notes, charts and playback                             |
| PPSX, POTX | Slide preview, playback, existing text and speaker notes                                                                      |
| XLSX, ODS  | Worksheets, values, formulas, cell formatting, cell comments, find and navigation; add, rename and reorder worksheets         |
| XLS        | Worksheets, values and comments; saving workbooks containing formulas is unavailable                                          |
| CSV, TSV   | View, find and edit cell text; retain the original delimiter format                                                           |

DOC, PPT, RTF, ODT and ODP need conversion to DOCX, PPTX or PDF first.

## Working with documents

**PDF:** Tap **Draw**, **Highlight** or **Text**, then interact with the page. Use **Select** to move or resize an annotation. **Color** and **Settings** adjust its appearance; selecting an annotation reveals editing, duplication and red deletion tools. **Pages** opens page thumbnails in an Acode dialog; select pages to rotate or delete them, or drag to reorder them. Separate commands add blank pages, PDF pages and images. Signatures can be drawn or typed.

PDF saving places the added annotations onto the pages. They remain editable while the tab is open; reopening the saved file displays them as page content. Signatures are visual marks, not digital certificates. Existing PDF text editing, secure redaction and form filling are not included. Added text supports Latin characters; unsupported glyphs produce an explanation when saving.

**Word (DOCX):** Tap the document to place the caret and start typing. Long press or double-tap a word to select it. The selection menu offers Cut, Copy, Paste and Select all; tap outside or use Back to dismiss it, then drag the blue handles to adjust the selection. Select text, then use **Bold**, **Italic**, **Underline**, **Strikethrough**, **Font family**, **Font size**, **Color** or **Text highlight** in the toolbar. **Align left**, **Align center**, **Align right** and **Justify** apply to the selected paragraphs. The font-size button shows the current size, such as **12 ▾**. Tap it to choose a preset or **Custom size** (1–200 pt). A dashed Bold, Italic, Underline or Strikethrough state, or **— ▾**, indicates mixed formatting. Changing the size preserves other formatting. Each change can be undone. Use **Bullets**, **Numbering**, **Table**, **Image** and **Page break** to add content. Tap an image, or hold it, to select it; drag its corners to resize proportionally, or drag the image to move it. **Image placement**, beside Delete at the toolbar’s right edge, offers Inline with text, Wrap text, Above and below text, Behind text and In front of text. Inline images move within the text; floating images move on their page. Tap elsewhere to deselect. Double-tap the page header to edit it; tap the body to return to the document. These move, resize and placement controls apply to images; tables remain in the document’s text flow. Select an image or a whole table to reveal the red **Delete object** tool at the toolbar’s right edge; Undo restores deleted objects. Text ranges and cell contents do not show this tool. The keyboard opens when you tap the page. Comments, fields, tracked changes, footers, embedded objects, external links and other advanced content currently make a document read-only. **Docs: Document information** explains why a file is read-only.

**PowerPoint (PPTX):** Tap a thumbnail to switch slides. The thumbnail strip also adds a slide at the end, duplicates or deletes the current slide, and reorders slides when you drag a thumbnail. Tap or hold an object to select it; double-tap text to type. Tap blank space to deselect. Use the toolbar to format text (including underline, strikethrough, font family, highlight and alignment), insert text boxes, shapes and images, duplicate or reorder the selected object, or organize slides. **Organize slides** opens a thumbnail grid: drag a handle or use Move earlier/later, then Apply. Cancel or Back leaves the order unchanged. Drag an object to move it and its corner controls to resize it; **Size and rotation** also accepts exact values. Removable objects and explicitly selected slides show Delete at the right edge; the final slide cannot be deleted. Speaker notes stay collapsed beneath the current slide; expand them and double-tap to edit. The title-bar **Play** button starts from the current slide without saving. Swipe, use the arrows or drag the position slider to move between slides; **Play presentation** advances automatically every five seconds. Use Back or **End presentation** to leave. Notes are excluded from playback. Tap **Fullscreen** for an immersive presentation when supported. Playback controls hide while idle; tap to reveal them. Common cached bar/column, stacked, line, area, pie/doughnut and scatter charts display offline. Charts remain read-only.

**Word templates (DOTX), PPSX and POTX:** Run **Docs: Edit document text** from the command palette, then select a text field. **Format**, **Color** and supported **Comment** tools apply to that field. **Text segment** lets you select another segment. **Docs: Preview document** shows the document with your edits. Search also locates text for editing. Speaker notes appear among PowerPoint’s text segments.

**Spreadsheets:** Select a cell, then tap **Edit cell**, double-tap it, or press Enter. An input bar opens below the grid; type a value or formula, then press Enter or tap **Done**. Escape cancels the edit. Tap a column letter or row number to select the whole column or row. Use **Bold**, **Italic**, **Underline**, **Strikethrough**, **Font family**, **Font size**, **Text color**, **Fill color**, alignment and **Wrap text** to format the selected cell, row or column. Worksheet tabs below the grid switch sheets; hold and drag a tab to reorder it, and use **Rename sheet** or **Add sheet** beside the tabs. Drag a column or row edge to resize it. Use **Comment** for a cell comment. Tap the target icon (**Go to cell**) in the document toolbar to go to another cell or range. Pinch to change cell size and swipe to scroll the visible range. Toolbar **Undo** and **Redo** restore previous cell edits. Find and navigation commands move between cells and worksheets. Formula results are calculated when the saved file is opened in Excel or LibreOffice. CSV and TSV contain text only and cannot store comments. Formatting or worksheet changes in CSV, TSV, ODS or XLS files are saved to a new XLSX file; Save asks where to put it and keeps the original unchanged. XLS formula saves report an error and keep your edits open.

DOCX and supported PPTX files support the direct editing operations above. Unsupported presentation structures remain read-only; unmapped slide objects stay locked. Complex layouts and fonts may look different, and playback excludes animations, transitions and embedded media. Templates retain their existing editing tools.

## Saving

Open document tabs and local drafts are recovered after restarting Acode. Saved tabs follow Acode’s **Remember files** setting. Recovery uses the latest completed local checkpoint; Save writes to the current destination. Closing and discarding a tab removes its draft. Undo history starts fresh after restart.

**Save** writes to the current location in the same format. New documents ask for a folder and filename. Files opened from a read-only location, including Open with and Share intents, can still be edited. Saving these files asks for an accessible folder and filename, suggests a copy name, and makes the saved copy the destination for subsequent saves. Document protection and unsupported-content safeguards still apply.

**Save As** chooses another location and offers overwrite or rename if needed. Cancelling or encountering a write error keeps your edits open. If access to the original is lost, use **Save As** to keep your changes. The tab badge and the existing quicktools Save indicator reflect unsaved edits. Undoing or restoring the saved content clears the document’s changed badge.

On Acode versions with document-save support, use the standard **Save** and **Save As** menu commands. On older versions, use **Docs: Save** and **Docs: Save As**. The existing quicktool Save button on directly editable documents and these shortcuts also work:

| Shortcut                       | Action                                  |
| ------------------------------ | --------------------------------------- |
| Ctrl/Cmd+S                     | Save                                    |
| Ctrl/Cmd+Shift+S               | Save As                                 |
| Ctrl/Cmd+Z                     | Undo                                    |
| Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y | Redo                                    |
| Ctrl/Cmd+F                     | Find                                    |
| Ctrl/Cmd+G                     | Go to page or cell                      |
| Ctrl/Cmd+Plus, Minus, 0        | Zoom in, out, fit width where available |
| Page Up / Page Down            | Previous / next page                    |

Cancellation or errors keep your edits. If a file changes outside the tab, reopen it or choose Save As. Closing an edited tab asks for confirmation. Local recovery does not replace saving a file.

## Compatibility and privacy

- Requires Acode 1.13.6 (version code 1023) or newer, on Android or iOS.
- Direct DOCX/PPTX editing and PDF require Android System WebView / Chrome 118 or newer. On versions 85–117, DOCX and PPTX open as read-only previews; spreadsheets and other Office tools require version 85 or newer.
- Documents and combined PDF sources are limited to 100 MB; PDFs support up to 500 pages. Large or complex files may exceed device memory.
- Password-protected PDFs are unsupported. Signed, script-driven and restricted documents are protected from editing. Protected worksheets, merged child cells and array formula cells cannot be edited here.
- Document scripts and macros are never executed. Linked online content is not loaded.
- PDF templates and export tools are no longer available. Previously stored template data is left untouched on the device.
