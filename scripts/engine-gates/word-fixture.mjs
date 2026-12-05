import {
	Document,
	Packer,
	Paragraph,
	TextRun,
	Table,
	TableRow,
	TableCell,
	WidthType,
} from "docx";
import fs from "node:fs/promises";
const doc = new Document({
	sections: [
		{
			children: [
				new Paragraph({
					children: [
						new TextRun({ text: "Direct editing", bold: true, size: 36 }),
					],
				}),
				new Paragraph("Type here. Keep the next paragraph unchanged."),
				new Paragraph({
					children: [
						new TextRun({ text: "Formatting stays readable.", italics: true }),
					],
				}),
				new Table({
					width: { size: 100, type: WidthType.PERCENTAGE },
					columnWidths: [4500, 4500],
					rows: [
						new TableRow({
							children: [
								new TableCell({ children: [new Paragraph("First")] }),
								new TableCell({ children: [new Paragraph("Second")] }),
							],
						}),
						new TableRow({
							children: [
								new TableCell({ children: [new Paragraph("Cell one")] }),
								new TableCell({ children: [new Paragraph("Cell two")] }),
							],
						}),
					],
				}),
			],
		},
	],
});
await fs.writeFile(".cache/word-standard.docx", await Packer.toBuffer(doc));
