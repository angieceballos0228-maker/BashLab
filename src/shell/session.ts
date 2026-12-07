// Ayudas para correr el intérprete sin terminal (pruebas y validadores).
import { Host, Shell, Machine, ExitSignal } from './interpreter';
import { Capture, In } from './streams';
import { createDeltasim, loginEnv, USERS } from '../world/deltasim';

export interface RunResult {
  stdout: string;
  stderr: string;
  status: number;
  sh: Shell;
  machine: Machine;
}

export interface RunOpts {
  machine?: Machine;
  stdin?: string;
  cwd?: string;
  args?: string[];
  name?: string;
  user?: string;
  interactive?: boolean; // formato de mensajes "bash: ..."
  speed?: number;
}

export function newShell(machine: Machine, host: Host, opts: { user?: string; cwd?: string; args?: string[]; name?: string; interactive?: boolean } = {}): Shell {
  const user = machine.users[opts.user ?? 'angie'] ?? USERS.angie;
  const sh = new Shell({ machine, host, user, env: loginEnv(user, machine.hostname), cwd: opts.cwd ?? user.home, argv0: opts.name ?? 'bash', args: opts.args, interactive: !!opts.interactive });
  sh.vars.get('PWD')!.s = sh.cwd;
  return sh;
}

/** Ejecuta un texto como script y regresa la salida capturada. */
export async function runScript(src: string, opts: RunOpts = {}): Promise<RunResult> {
  const machine = opts.machine ?? createDeltasim();
  const host = new Host(null, null);
  host.speed = opts.speed ?? 1000;
  const out = new Capture();
  const err = new Capture();
  const sh = newShell(machine, host, { cwd: opts.cwd, args: opts.args, name: opts.name ?? 'script.sh' });
  sh.fds = [In.fromString(opts.stdin ?? ''), out, err];
  if (opts.interactive) sh.msgInteractive = true;
  let status: number;
  try {
    status = await sh.runSource(src, { name: opts.name ?? 'script.sh' });
  } catch (e) {
    if (e instanceof ExitSignal) status = e.code;
    else if ((e as any)?.code !== undefined && (e as any)?.sig) status = (e as any).code;
    else throw e;
  }
  return { stdout: out.text, stderr: err.text, status, sh, machine };
}
