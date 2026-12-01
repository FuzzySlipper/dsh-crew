import { Readable } from "node:stream";
import { BlockList, isIP } from "node:net";
//#region src/trust.ts
/** Which source addresses count as the trusted network. */
/** Loopback, private LAN, link-local, and Tailscale (CGNAT and its IPv6 range). */
const DEFAULT_NETWORKS = [
	"127.0.0.0/8",
	"10.0.0.0/8",
	"172.16.0.0/12",
	"192.168.0.0/16",
	"169.254.0.0/16",
	"100.64.0.0/10",
	"::1/128",
	"fc00::/7",
	"fe80::/10"
];
/** A matcher for CIDR blocks; throws on a malformed entry so a bad config fails at load. */
function trustedNetworks(cidrs) {
	const list = new BlockList();
	for (const cidr of cidrs) {
		const [address, bits] = cidr.split("/");
		const family = isIP(address ?? "");
		const prefix = Number(bits);
		if (family === 0 || !Number.isInteger(prefix) || prefix < 0 || prefix > (family === 4 ? 32 : 128)) throw new Error(`dsh-crew-trusted-network: not a CIDR block: ${cidr}`);
		list.addSubnet(address, prefix, family === 4 ? "ipv4" : "ipv6");
	}
	return (raw) => {
		let address = raw.trim();
		if (address.startsWith("[") && address.includes("]")) address = address.slice(1, address.indexOf("]"));
		const zone = address.indexOf("%");
		if (zone >= 0) address = address.slice(0, zone);
		const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
		if (mapped) address = mapped[1];
		const family = isIP(address);
		if (family === 0) return false;
		return list.check(address, family === 4 ? "ipv4" : "ipv6");
	};
}
/**
* Whether a request comes from the trusted network: its socket's address is
* trusted and, when a proxy names earlier hops in X-Forwarded-For, every one of
* them is too. A request whose source address cannot be seen is not trusted.
*/
function fromTrustedNetwork(trusted, remoteAddress, forwardedFor) {
	if (!remoteAddress || !trusted(remoteAddress)) return false;
	if (forwardedFor == null) return true;
	const hops = (typeof forwardedFor === "string" ? [forwardedFor] : forwardedFor).flatMap((value) => value.split(",")).map((hop) => hop.trim());
	if (hops.some((hop) => hop === "")) return false;
	return hops.every((hop) => trusted(stripPort(hop)));
}
/** X-Forwarded-For entries may carry a port: 1.2.3.4:5678 or [::1]:5678. */
function stripPort(hop) {
	if (hop.startsWith("[")) return hop;
	const parts = hop.split(":");
	return parts.length === 2 ? parts[0] : hop;
}
//#endregion
//#region src/index.ts
/**
* dsh-crew-trusted-network: sign in a browser on the trusted network without
* the launch-token link. It registers one more credential verifier beside the
* stock token provider. A request whose socket address is loopback, private
* LAN or Tailscale, and whose X-Forwarded-For hops (if a proxy added any) are
* all on those networks too, speaks as the owner, as a signed-in browser does.
* Anything else falls through to the token provider unchanged.
*
* The root page is the one place DSH authenticates without the socket (its
* remote-connection route checks again from the Fetch request alone), so this
* plugin answers GET / itself for an admitted trusted-network browser, serving
* the Web app's index.html as that route does after a successful sign-in.
*
* DSH's Host/Origin fence still runs before authentication, so a page from
* another site cannot drive DSH through a browser on the LAN. The network is
* the trust boundary, as it is for crew-board's pages.
*/
const name = "dsh-crew-trusted-network";
const inject = ["connection", "connection.authentication"];
function apply(ctx, config) {
	const trusted = trustedNetworks(config?.networks ?? DEFAULT_NETWORKS);
	const peer = ctx.connection.createPeer({ principal: { kind: "owner" } });
	const admits = (request) => {
		const socket = request.socket;
		return fromTrustedNetwork(trusted, socket?.remoteAddress, header(request.headers, "x-forwarded-for"));
	};
	ctx.connection.authentication.register({ authenticate: (request) => admits(request) ? peer : void 0 });
	ctx.inject(["webServer"], (webCtx) => {
		webCtx.on("webserver/request", async (request, response, next) => {
			const url = new URL(request.url ?? "/", "http://dsh.invalid");
			if (request.method !== "GET" && request.method !== "HEAD" || url.pathname !== "/" || url.search !== "") {
				await next();
				return;
			}
			const facts = {
				headers: request.headers,
				method: request.method,
				url: url.href,
				socket: request.socket
			};
			if (!admits(facts)) {
				await next();
				return;
			}
			const admission = webCtx.connection.admit(facts);
			if (!("peer" in admission)) {
				await next();
				return;
			}
			const page = await webCtx.webServer.readResource(new Request(new URL("/index.html", `http://${request.headers.host ?? "dsh.invalid"}`), {
				method: request.method,
				headers: headersOf(request.headers)
			}), admission.peer);
			response.writeHead(page.status, Object.fromEntries(page.headers));
			if (page.body === null || request.method === "HEAD") {
				response.end();
				return;
			}
			Readable.fromWeb(page.body).pipe(response);
		});
	});
}
function headersOf(headers) {
	const out = new Headers();
	for (const [key, value] of Object.entries(headers)) {
		if (value === void 0) continue;
		for (const one of Array.isArray(value) ? value : [value]) out.append(key, one);
	}
	return out;
}
function header(headers, key) {
	if (typeof headers.get === "function") return headers.get(key);
	return headers[key];
}
//#endregion
export { apply, inject, name };
