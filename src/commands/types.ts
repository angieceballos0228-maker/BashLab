import type { In, Out } from '../shell/streams';
import type { Shell, Proc, Fd } from '../shell/interpreter';

export interface CmdCtx {
  argv: string[];
  name: string;
  bin: string;
  stdin: In;
  stdout: Out;
  stderr: Out;
  fds: (Fd | undefined)[];
  env: Map<string, string>;
  sh: Shell;
  proc: Proc;
  err(msg: string): void | Promise<void>;
}

export type CommandImpl = (c: CmdCtx) => Promise<number>;
