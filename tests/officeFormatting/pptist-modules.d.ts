// Resolved from the pinned PPTist checkout by vitest.config.ts.
declare module "prosemirror-schema-basic" {
	export const schema: import("prosemirror-model").Schema;
}
declare module "pptist/utils/prosemirror/schema/marks" {
	const marks: Record<string, import("prosemirror-model").MarkSpec>;
	export default marks;
}
