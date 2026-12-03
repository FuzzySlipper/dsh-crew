import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
//#region src/status.ts
/** The run record as run-update.sh writes it, with a running record whose unit has gone read as interrupted. */
function readRun(recordText, logText, unitActive, tailLines = 80) {
	const log = tail(logText ?? "", tailLines);
	if (recordText === null) return {
		state: "none",
		unit: null,
		startedAt: null,
		endedAt: null,
		exitCode: null,
		log
	};
	let record;
	try {
		record = JSON.parse(recordText);
	} catch {
		return {
			state: "none",
			unit: null,
			startedAt: null,
			endedAt: null,
			exitCode: null,
			log
		};
	}
	let state = record.state === "running" || record.state === "succeeded" || record.state === "failed" ? record.state : "none";
	if (state === "running" && unitActive === false) state = "interrupted";
	return {
		state,
		unit: record.unit || null,
		startedAt: record.startedAt ?? null,
		endedAt: record.endedAt ?? null,
		exitCode: typeof record.exitCode === "number" ? record.exitCode : null,
		log
	};
}
/** The last lines of a log, without a trailing blank line. */
function tail(text, lines) {
	const all = text.replace(/\s+$/, "").split("\n");
	return all.slice(Math.max(0, all.length - lines)).join("\n");
}
/** A package.json's version field, or null. */
function versionOf(packageJson) {
	if (packageJson === null) return null;
	try {
		const value = JSON.parse(packageJson).version;
		return typeof value === "string" ? value : null;
	} catch {
		return null;
	}
}
//#endregion
//#region src/index.ts
/**
* dsh-crew-updater: a Settings page showing the DSH checkout's version and how
* far it is behind upstream, with a button that runs dsh-crew's update.sh.
*
* The server half answers two routes under /dsh-crew-updater, registered on
* DSH's web server with its default `required` authentication, so the Host and
* Origin fence and browser sign-in (or dsh-crew-trusted-network) apply:
*
*   GET  /dsh-crew-updater/status[?refresh=1]  versions, commits behind, last run
*   POST /dsh-crew-updater/update              start update.sh
*
* An update runs run-update.sh in its own transient systemd user unit, so it
* outlives the dsh-web restart that update.sh ends with; the run's state and
* output go to ~/.local/state/dsh-crew-updater, which the page polls.
*/
const name = "dsh-crew-updater";
const inject = ["webServer"];
const ROUTE = "/dsh-crew-updater";
const RUNNER = join(dirname(fileURLToPath(import.meta.url)), "..", "run-update.sh");
function apply(ctx, config) {
	const home = homedir();
	const dshDir = config?.dshDir ?? join(home, "system", "dsh");
	const updateScript = config?.updateScript ?? join(home, "dev", "dsh-crew", "update.sh");
	const crewDir = dirname(updateScript);
	const stateDir = config?.stateDir ?? join(home, ".local", "state", "dsh-crew-updater");
	const fetchMs = (config?.fetchMinutes ?? 10) * 6e4;
	const fetchedAt = /* @__PURE__ */ new Map();
	async function repo(name, dir, refresh) {
		const git = (...args) => run("git", [
			"-C",
			dir,
			...args
		], 6e4);
		try {
			const last = fetchedAt.get(dir) ?? 0;
			if (refresh || Date.now() - last > fetchMs) {
				await git("fetch", "--quiet");
				fetchedAt.set(dir, Date.now());
			}
			const [branch, head, dirty] = await Promise.all([
				git("rev-parse", "--abbrev-ref", "HEAD"),
				git("log", "-1", "--format=%h%x09%cI%x09%s"),
				git("status", "--porcelain", "--untracked-files=no")
			]);
			const [commit = "", committedAt = "", subject = ""] = head.trim().split("	");
			const upstream = (await git("rev-parse", "--abbrev-ref", "@{upstream}").catch(() => "")).trim() || null;
			let behind = null, ahead = null, upstreamCommit = null, upstreamVersion = null;
			if (upstream !== null) {
				const counts = (await git("rev-list", "--left-right", "--count", `HEAD...${upstream}`)).trim().split(/\s+/);
				ahead = Number(counts[0]);
				behind = Number(counts[1]);
				upstreamCommit = (await git("rev-parse", "--short", upstream)).trim();
				upstreamVersion = versionOf(await git("show", `${upstream}:package.json`).catch(() => null));
			}
			const version = versionOf(await readFile(join(dir, "package.json"), "utf8").catch(() => null));
			return {
				name,
				dir,
				branch: branch.trim(),
				commit,
				subject,
				committedAt,
				upstream,
				upstreamCommit,
				behind,
				ahead,
				dirty: dirty.trim() !== "",
				version,
				upstreamVersion,
				error: null
			};
		} catch (error) {
			return {
				name,
				dir,
				branch: "",
				commit: "",
				subject: "",
				committedAt: "",
				upstream: null,
				upstreamCommit: null,
				behind: null,
				ahead: null,
				dirty: false,
				version: null,
				upstreamVersion: null,
				error: String(error.message ?? error)
			};
		}
	}
	async function runStatus() {
		const record = await readFile(join(stateDir, "run.json"), "utf8").catch(() => null);
		const log = await readFile(join(stateDir, "update.log"), "utf8").catch(() => null);
		let unitActive = null;
		const unit = record === null ? null : (() => {
			try {
				return JSON.parse(record).unit ?? null;
			} catch {
				return null;
			}
		})();
		if (unit) unitActive = (await run("systemctl", [
			"--user",
			"is-active",
			unit
		], 1e4).catch(() => "inactive")).trim() === "active";
		return readRun(record, log, unitActive);
	}
	async function start() {
		const current = await runStatus();
		if (current.state === "running") return {
			status: 409,
			body: {
				error: "an update is already running",
				run: current
			}
		};
		const unit = `dsh-crew-update-${Date.now()}`;
		const env = {
			PATH: process.env.PATH ?? "/usr/bin:/bin",
			HOME: home,
			DSH_SOURCE_DIR: dshDir,
			DSH_CREW_UPDATE_SCRIPT: updateScript,
			DSH_CREW_UPDATER_STATE: stateDir,
			DSH_CREW_UPDATER_UNIT: unit
		};
		if (process.env.DSH_HOME) env.DSH_HOME = process.env.DSH_HOME;
		await run("systemd-run", [
			"--user",
			`--unit=${unit}`,
			"--collect",
			"--quiet",
			`--description=DSH update from the Settings page`,
			`--working-directory=${crewDir}`,
			...Object.entries(env).map(([k, v]) => `--setenv=${k}=${v}`),
			RUNNER
		], 3e4);
		ctx.logger.info(`dsh-crew-updater: started ${unit}`);
		return {
			status: 202,
			body: {
				started: true,
				unit
			}
		};
	}
	ctx.effect(() => ctx.webServer.register({
		kind: "prefix",
		path: ROUTE,
		handler: async (req, res) => {
			const url = new URL(req.url ?? "/", "http://dsh.invalid");
			try {
				if (url.pathname === `${ROUTE}/status` && req.method === "GET") {
					const refresh = url.searchParams.has("refresh");
					const [dsh, crew, update] = await Promise.all([
						repo("DeepSeek Harness", dshDir, refresh),
						repo("dsh-crew", crewDir, refresh),
						runStatus()
					]);
					return json(res, 200, {
						dsh,
						crew,
						run: update,
						checkedAt: new Date(Math.min(fetchedAt.get(dshDir) ?? Date.now(), fetchedAt.get(crewDir) ?? Date.now())).toISOString()
					});
				}
				if (url.pathname === `${ROUTE}/update` && req.method === "POST") {
					const result = await start();
					return json(res, result.status, result.body);
				}
				return json(res, 404, { error: "not found" });
			} catch (error) {
				ctx.logger.warn("dsh-crew-updater", error);
				return json(res, 500, { error: String(error.message ?? error) });
			}
		}
	}), "dsh-crew-updater: routes");
}
function json(res, status, body) {
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store"
	});
	res.end(JSON.stringify(body));
}
function run(command, args, timeout) {
	return new Promise((resolve, reject) => {
		execFile(command, args, {
			timeout,
			maxBuffer: 4 << 20
		}, (error, stdout, stderr) => {
			if (error) reject(/* @__PURE__ */ new Error(`${command} ${args[0] ?? ""}: ${(stderr || error.message).trim()}`));
			else resolve(stdout);
		});
	});
}
//#endregion
export { apply, inject, name };
