import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { compile } from "sass";

// Uses an isolated Chrome profile and its debugger pipe: no server or browser dependency.
const candidates = process.env.CHROME_BIN
	? [process.env.CHROME_BIN]
	: process.platform === "darwin"
		? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
		: [
				"/usr/bin/chromium",
				"/usr/bin/chromium-browser",
				"/usr/bin/google-chrome",
			];
const chrome = (
	await Promise.all(
		candidates.map(
			async (p) =>
				await fs.access(p).then(
					() => p,
					() => undefined,
				),
		),
	)
).find(Boolean);

test(
	"virtual spreadsheet columns retain their geometry as cell contents change",
	{
		skip:
			!chrome &&
			"Install Chrome or set CHROME_BIN to run the browser-layout regression",
		timeout: 60000,
	},
	async (t) => {
		const root = process.cwd();
		const temporary = await fs.mkdtemp(
			path.join(os.tmpdir(), "docs-sheet-layout-"),
		);
		const browser = spawn(
			chrome,
			[
				"--headless",
				"--disable-gpu",
				"--no-first-run",
				"--no-default-browser-check",
				"--remote-debugging-pipe",
				`--user-data-dir=${temporary}`,
			],
			{ stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] },
		);
		let sequence = 0,
			buffer = "",
			diagnostics = "";
		const pending = new Map();
		browser.stderr.on("data", (data) => {
			diagnostics += data;
		});
		browser.stdio[4].on("data", (data) => {
			buffer += data;
			let end;
			while ((end = buffer.indexOf("\0")) !== -1) {
				const message = JSON.parse(buffer.slice(0, end));
				buffer = buffer.slice(end + 1);
				const job = pending.get(message.id);
				if (!job) continue;
				pending.delete(message.id);
				clearTimeout(job.timer);
				if (message.error) job.reject(Error(JSON.stringify(message.error)));
				else job.resolve(message.result);
			}
		});
		const call = (method, params = {}, sessionId) =>
			new Promise((resolve, reject) => {
				const id = ++sequence;
				const timer = setTimeout(
					() => reject(Error(`${method} timed out: ${diagnostics}`)),
					25000,
				);
				pending.set(id, { resolve, reject, timer });
				browser.stdio[3].write(
					JSON.stringify({ id, method, params, sessionId }) + "\0",
				);
			});
		t.after(async () => {
			for (const job of pending.values()) clearTimeout(job.timer);
			if (browser.exitCode === null && browser.signalCode === null) {
				const exited = once(browser, "exit");
				browser.stdio[3].write(
					JSON.stringify({ id: ++sequence, method: "Browser.close" }) + "\0",
				);
				const fallback = setTimeout(() => browser.kill(), 2000);
				await exited;
				clearTimeout(fallback);
			}
			await fs.rm(temporary, { recursive: true, force: true });
		});
		const { outputFiles } = await build({
			stdin: { contents: fixture, loader: "jsx", resolveDir: root },
			bundle: true,
			write: false,
			format: "iife",
			globalName: "sheetLayout",
			jsx: "automatic",
			loader: { ".scss": "empty" },
			alias: Object.fromEntries(
				["host", "components"].map((name) => [
					name,
					path.join(root, "src", name),
				]),
			),
			plugins: [
				{
					name: "app-shell",
					setup(b) {
						b.onResolve({ filter: /^\.\.\/App$/ }, () => ({
							path: "shell",
							namespace: "test",
						}));
						b.onLoad({ filter: /.*/, namespace: "test" }, () => ({
							contents:
								"export const Loading=()=>null; export const Message=()=>null;",
							loader: "js",
						}));
					},
				},
			],
		});
		const css = ["src/styles.scss", "src/office/office.scss"]
			.map((file) => compile(file).css)
			.join("\n");
		const { targetId } = await call("Target.createTarget", {
			url: "about:blank",
		});
		const { sessionId } = await call("Target.attachToTarget", {
			targetId,
			flatten: true,
		});
		const evaluate = async (expression) => {
			const result = await call(
				"Runtime.evaluate",
				{ expression, awaitPromise: true, returnByValue: true },
				sessionId,
			);
			assert.ok(
				!result.exceptionDetails,
				JSON.stringify(result.exceptionDetails),
			);
			return result.result.value;
		};
		await evaluate(
			`document.open();document.write('<!doctype html><style>html,body{height:100%;margin:0}</style><body></body>');document.close();window.testStyles=${JSON.stringify(css)}`,
		);
		await evaluate(outputFiles[0].text);
		for (const width of [390, 1280]) {
			await call(
				"Emulation.setDeviceMetricsOverride",
				{ width, height: 844, deviceScaleFactor: 1, mobile: false },
				sessionId,
			);
			const results = await evaluate("sheetLayout.check()");
			t.diagnostic(JSON.stringify({ width, results }));
		}
		await call(
			"Emulation.setDeviceMetricsOverride",
			{ width: 390, height: 844, deviceScaleFactor: 1, mobile: false },
			sessionId,
		);
		await call(
			"Emulation.setTouchEmulationEnabled",
			{ enabled: true, maxTouchPoints: 2 },
			sessionId,
		);
		for (const [axis, scale, hold, readOnly] of [
			["column", 1, true, false],
			["row", 0.5, true, false],
			["row", 1, false, false],
			["column", 1, true, true],
			["row", 0.5, true, true],
		]) {
			const point = await evaluate(
				`sheetLayout.prepareResize("${axis}",${scale},${readOnly})`,
			);
			const touch = (type, x, y) =>
				call(
					"Input.dispatchTouchEvent",
					{ type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 0 }] },
					sessionId,
				);
			await touch("touchStart", point.x, point.y);
			if (hold) await new Promise((resolve) => setTimeout(resolve, 550));
			for (let step = 1; step <= 8; step++) {
				const delta = ((hold ? 40 * scale : -80) * step) / 8;
				await touch(
					"touchMove",
					point.x + (axis === "column" ? delta : 0),
					point.y + (axis === "row" ? delta : 0),
				);
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
			if (process.env.SHEET_LAYOUT_SCREENSHOT && axis === "row" && hold) {
				const screenshot = await call("Page.captureScreenshot", {}, sessionId);
				await fs.writeFile(
					process.env.SHEET_LAYOUT_SCREENSHOT,
					Buffer.from(screenshot.data, "base64"),
				);
			}
			await touch("touchEnd");
			await evaluate(`sheetLayout.checkGesture(${hold ? 40 : 0})`);
		}
	},
);

const fixture = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import * as XLSX from 'xlsx';
import Spreadsheet from './src/office/Spreadsheet';
import {WorkspaceContext} from './src/host/WorkspaceContext';
import {createActionRegistry} from './src/host/actionRegistry';

const hostElement = document.createElement('div');
document.body.append(hostElement);
const root = hostElement.attachShadow({mode:'open'});
const style = document.createElement('style');
style.textContent = window.testStyles;
root.append(style);
const mount = document.createElement('div');
mount.style.cssText = 'display:flex;flex:1;min-width:0;min-height:0';
root.append(mount);
const registry = createActionRegistry();
let capture, dirty, answer;
const host = {
 ...registry, root, input:{name:'layout.xlsx'}, isActive:()=>true,
 setDirty:value=>{dirty=value}, registerSave:()=>()=>{},
 registerRecovery:fn=>{capture=fn;return()=>{}},
 dialogs:{busy:false,prompt:async()=>answer,error:message=>{throw Error(String(message))}}
};
const book = XLSX.utils.book_new();
const sheet = XLSX.utils.aoa_to_sheet(Array.from({length:20000}, (_,i)=>[
 i%400>=100 && i%400<200 ? 'A much longer value in the first column'.repeat(4) : 'Row '+(i+1),
 i%400>=250 && i%400<350 ? 'Another long value in column two'.repeat(4) : i+1
]));
sheet.A101.c = [{a:'Test',t:'A comment on a long value'}];
const sourceRows = {400:12,500:800};
sheet['!rows']=[];
for (const [row,size] of Object.entries(sourceRows)) sheet['!rows'][row]={hpt:size*3/4};
XLSX.utils.book_append_sheet(book, sheet, 'Data');
const file = new File([XLSX.write(book,{type:'array',bookType:'xlsx'})], 'layout.xlsx');
const editor = createRoot(mount);
const renderSheet = () => editor.render(<WorkspaceContext value={host}><Spreadsheet file={file}/></WorkspaceContext>);
renderSheet();
const wait = () => new Promise(resolve=>setTimeout(resolve,60));
const expect = (value,message) => {if(!value) throw Error(message)};
const near = (a,b,message) => expect(Math.abs(a-b)<1,message+': '+a+' vs '+b);
const grid = () => root.querySelector('.sheet-grid');
const table = () => root.querySelector('table');
const widths = () => [...table().querySelectorAll('thead th')].map(e=>e.getBoundingClientRect().width);
const position = async () => (await capture()).value;
async function action(id,value) {answer=value;await registry.actions[id]();await wait()}
async function scroll(row) {
 for(let attempt=0;attempt<20;attempt++) {
  const state=await position(), from=state.topRow;
  const offsets={...sourceRows,...state.dimensions?.Data?.rows};
  const offset=row=>row*34+Object.entries(offsets).reduce((sum,[index,height])=>Number(index)<row?sum+height-34:sum,0);
  const step=from+Math.max(-4000,Math.min(4000,row-from));
  const first=table().querySelector('[data-sheet-row]');
    const spacer=first.previousElementSibling?.querySelector('td');
  const baseOffset=offset(Number(first.dataset.sheetRow))-(spacer?parseFloat(spacer.style.height):0);
  grid().scrollTop=(offset(step)-baseOffset+7)*Number(table().style.zoom);
  await wait();
  if((await position()).topRow===row) return;
 }
 throw Error('Failed to scroll to row '+row);
}
export async function check() {
 for(let i=0;i<100 && !table()?.querySelector('[data-sheet-row]');i++) await wait();
 expect(table()?.querySelector('[data-sheet-row]'),'Spreadsheet did not load');
 await action('fit-width');
 const results=[];
 for(const scale of [1,.75,.5]) {
  if(scale!==1) await action('zoom-out');
  await action('go-to','A1');
  await scroll(0);
  const expected=widths();
  near(expected[0],52*scale,'Fixed row-number gutter');
  const nominal=innerWidth<=480?90:100;
  const dataWidth=Math.max(nominal*scale,(grid().clientWidth-52*scale)/(expected.length-1));
  expected.slice(1).forEach(w=>near(w,dataWidth,'Equal data-column widths'));
  grid().scrollLeft=120;
  const left=grid().scrollLeft;
  const cell=root.querySelector('[aria-label="A1: Row 1"]');
  cell.focus({preventScroll:true});
  for(const row of [100,280,9510,10100,19900,9510,280,0]) {
   await scroll(row);
   widths().forEach((w,i)=>near(w,expected[i],'Width changed while scrolling to '+row));
   near(grid().scrollLeft,left,'Horizontal position changed');
   expect(root.querySelectorAll('[data-sheet-row]').length<90,'Rows were not virtualized');
   if(row===100) expect(root.activeElement===cell && cell.isConnected,'Focused row was removed');
  }
  for (const [row,size] of Object.entries(sourceRows)) {
   await scroll(Number(row));
   near(root.querySelector('[data-sheet-row="'+row+'"]').getBoundingClientRect().height,size*scale,'Imported row size');
  }
  expect(dirty===false,'Scrolling changed the workbook');
  await action('go-to','A1');
  await action('edit-cell','An edited value much longer than its column'.repeat(5));
  await action('comment','Comment added through the real document action');
  expect(dirty===true,'Edits were not applied');
  widths().forEach((w,i)=>near(w,expected[i],'Edits or comments resized columns'));
  const edited=root.querySelector('[aria-selected="true"][role="gridcell"] .sheet-cell-content');
  expect(edited.scrollWidth>edited.clientWidth,'Long content was not clipped');
  expect(getComputedStyle(edited).textOverflow==='ellipsis','Long content lost ellipsis');
  await action('undo');await action('undo');
  expect(dirty===false,'Undo did not return to saved content');
  await action('go-to','A20001');
  widths().forEach((w,i)=>near(w,expected[i],'Empty rows changed widths'));
  grid().scrollLeft=120;await wait();
  const before=await position();
  hostElement.style.display='none';await wait();
  grid().scrollLeft=0;grid().scrollTop=0;
  hostElement.style.display='flex';await wait();await wait();
  const after=await position();
  expect(after.topRow===before.topRow,'Hidden tab lost its reading position');
  near(after.left,before.left,'Hidden tab lost its horizontal position');
  widths().forEach((w,i)=>near(w,expected[i],'Tab restoration changed widths'));
  expect(dirty===false,'Viewport changes made the workbook dirty');
  results.push({scale,widths:expected});
 }
 await action('fit-width');
 await action('go-to','A1');
 const selected=root.querySelector('[aria-selected="true"][role="gridcell"]');
 const registrations=registry.getToolbar().length;
 function keyboardSize(axis,index,delta) {
  const handle=root.querySelector('[data-sheet-resize="'+axis+'"][data-index="'+index+'"]');
  expect(handle,'Resize handle is missing');
  handle.focus({preventScroll:true});
  const key=axis==='row'?'ArrowDown':'ArrowRight';
  for(let i=0;i<delta;i++) handle.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,composed:true}));
  handle.dispatchEvent(new KeyboardEvent('keyup',{key,bubbles:true,composed:true}));
 }
 keyboardSize('row',0,40);await wait();await wait();
 near(root.querySelector('[data-sheet-row="0"]').getBoundingClientRect().height,74,'Resized row height');
 expect(selected.getAttribute('aria-selected')==='true','Resizing changed selected cell');
 await action('go-to','A10001');
 keyboardSize('row',10000,20);await wait();await wait();
 for(const row of [9510,10100,19900,9510,100,0]) {await scroll(row);expect((await position()).topRow===row,'Variable row anchor changed');}
 const beforeZoom=await position();
 await action('zoom-out');await action('zoom-out');
 expect((await position()).topRow===beforeZoom.topRow,'Variable row anchor lost through zoom');
 await action('fit-width');await action('go-to','A1');
 const original=widths()[1];
 keyboardSize('column',0,30);await wait();
 near(widths()[1],original+30,'Explicit column width');
 expect(dirty===true,'Persistent dimensions were not dirty');
 await action('undo');near(widths()[1],original,'Column undo');
 await action('redo');near(widths()[1],original+30,'Column redo');
 await action('undo');await action('undo');await action('undo');
 expect(dirty===false,'Resize undo failed to reach saved state');
 expect(registry.getToolbar().length===registrations,'Resizing changed the command catalog');
 return results;
}
let beforeGesture;
export async function prepareResize(axis,scale=1,readOnly=false) {
 host.input.readOnly=readOnly;renderSheet();await wait();
 await action('fit-width');
 if(scale===.5) {await action('zoom-out');await action('zoom-out');}
 await action('go-to','A1');
 grid().scrollTop=0;grid().scrollLeft=0;await wait();
 const index=axis==='row'?4:0;
 const handle=root.querySelector('[data-sheet-resize="'+axis+'"][data-index="'+index+'"]');
 const box=handle.getBoundingClientRect();
 beforeGesture={axis,index,active:root.activeElement,size:axis==='row'?34:widths()[1]/scale};
 return {x:box.x+box.width/2,y:box.y+box.height/2,size:beforeGesture.size};
}
export async function checkGesture(delta) {
 await wait();await wait();
 const state=await position(), g=beforeGesture;
 const size=state.dimensions?.Data?.[g.axis==='row'?'rows':'columns']?.[g.index];
 if(delta) {
  near(size,g.size+delta,'Touch resize committed the wrong size');
  expect(dirty===!host.input.readOnly,'Touch resize has incorrect dirty state');
  if(host.input.readOnly) expect(registry.getToolbar().find(t=>t.id==='edit-cell').disabled,'Viewing-only resize enabled editing');
  expect(root.activeElement===g.active,'Touch resize moved focus');
  await action('undo');expect(dirty===false,'Touch resize was not one undo step');
 } else {
  expect(size===undefined && dirty===false,'Immediate swipe resized the sheet');
  expect(grid().scrollTop>0,'Immediate swipe failed to scroll');
 }
}
`;
