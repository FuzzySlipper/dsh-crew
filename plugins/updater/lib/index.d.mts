import { Context } from "@deepseek-ai/cordis";

//#region src/index.d.ts
declare const name = "dsh-crew-updater";
declare const inject: string[];
interface Config {
  /** The DSH checkout dsh-web runs from; default ~/system/dsh. */
  dshDir?: string;
  /** dsh-crew's update.sh; default ~/dev/dsh-crew/update.sh. */
  updateScript?: string;
  /** Where run state and the log go; default ~/.local/state/dsh-crew-updater. */
  stateDir?: string;
  /** How long a fetch of upstream is reused, in minutes; default 10. */
  fetchMinutes?: number;
}
declare function apply(ctx: Context, config: Config | undefined): void;
//#endregion
export { Config, apply, inject, name };