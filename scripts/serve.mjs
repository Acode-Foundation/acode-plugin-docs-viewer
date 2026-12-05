import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { networkInterfaces } from "node:os";
import { ARCHIVE_NAME } from "./pack.mjs";

export async function startDevServer({
	root,
	host = process.env.HOST || "0.0.0.0",
	port = Number(process.env.PORT || 5500),
}) {
	if (!Number.isInteger(port) || port < 0 || port > 65535)
		throw Error("PORT must be an integer between 0 and 65535.");
	const server = http.createServer(async (req, res) => {
		res.setHeader("Access-Control-Allow-Origin", "*");
		res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
		res.setHeader("Access-Control-Allow-Headers", "*");
		res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
		if (req.method === "OPTIONS") {
			res.writeHead(204);
			res.end();
			return;
		}
		if (req.method !== "GET" && req.method !== "HEAD") {
			res.writeHead(405, { Allow: "GET, HEAD, OPTIONS" });
			res.end("Method not allowed");
			return;
		}
		const pathname = req.url?.split("?")[0];
		if (pathname !== "/dist.zip" && pathname !== `/${ARCHIVE_NAME}`) {
			res.writeHead(404);
			res.end("Plugin archive: /dist.zip");
			return;
		}
		try {
			const bytes = await fs.readFile(path.join(root, ARCHIVE_NAME));
			res.writeHead(200, {
				"Content-Type": "application/zip",
				"Content-Length": bytes.length,
				"Content-Disposition": `attachment; filename="${ARCHIVE_NAME}"`,
			});
			res.end(req.method === "HEAD" ? undefined : bytes);
		} catch {
			res.writeHead(503);
			res.end("Plugin build is unavailable. Check the development terminal.");
		}
	});
	await new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, host, () => {
			server.off("error", reject);
			resolve();
		});
	});
	const actualPort = server.address().port;
	const addresses =
		host === "0.0.0.0"
			? [
					...new Set(
						Object.values(networkInterfaces())
							.flat()
							.filter(
								(address) =>
									address && !address.internal && address.family === "IPv4",
							)
							.map((address) => address.address),
					),
				]
			: [host];
	if (host === "0.0.0.0") addresses.push("127.0.0.1");
	for (const address of addresses)
		console.log(
			`Plugin install URL: http://${address.includes(":") ? `[${address}]` : address}:${actualPort}/dist.zip`,
		);
	return server;
}
