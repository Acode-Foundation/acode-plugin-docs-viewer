declare module "*.scss";
declare module "*.css";
declare module "*.woff?inline" {
	const value: string;
	export default value;
}
declare let __webpack_public_path__: string;
interface Window {
	acode?: import("./host/types").Acode;
	editorManager: import("./host/types").EditorManager;
}

declare module "*.svg?raw" {
	const svg: string;
	export default svg;
}
