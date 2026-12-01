import { Context } from "@deepseek-ai/cordis";

//#region src/index.d.ts
declare const name = "dsh-crew-trusted-network";
declare const inject: string[];
interface Config {
  /** CIDR blocks whose browsers are admitted; defaults to loopback, private LAN and Tailscale. */
  networks?: string[];
}
declare function apply(ctx: Context, config: Config | undefined): void;
//#endregion
export { Config, apply, inject, name };