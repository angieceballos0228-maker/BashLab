// Semilla determinista del servidor local "deltasim" (donde vive Angie). Todo es ficticio.
import { VFS, type VNode, type User } from '../vfs/vfs';
import { Machine } from '../shell/interpreter';
import { COMMANDS } from '../commands';

export const SEED_TIME = new Date(2026, 10, 20, 9, 15, 0).getTime();

export const USERS: Record<string, User> = {
  root: { name: 'root', uid: 0, groups: ['root'], home: '/root' },
  angie: { name: 'angie', uid: 1000, groups: ['angie', 'superv'], home: '/home/angie' },
  informix: { name: 'informix', uid: 200, groups: ['informix'], home: '/home/informix' },
};

type Spec = string | { c: string; mode?: number; owner?: string; t?: number } | { dir: Record<string, Spec>; mode?: number; owner?: string } | { link: string };

function build(spec: Spec, owner: string, t: number): VNode {
  if (typeof spec === 'string') return { type: 'file', mode: 0o644, owner, group: owner, mtime: t, content: spec };
  if ('link' in spec) return { type: 'link', mode: 0o777, owner: 'root', group: 'root', mtime: t, target: spec.link };
  if ('dir' in spec) {
    const o = spec.owner ?? owner;
    const n: VNode = { type: 'dir', mode: spec.mode ?? 0o755, owner: o, group: o, mtime: t, children: new Map() };
    for (const [k, v] of Object.entries(spec.dir)) n.children!.set(k, build(v, o, t));
    return n;
  }
  const o = spec.owner ?? owner;
  return { type: 'file', mode: spec.mode ?? 0o644, owner: o, group: o, mtime: spec.t ?? t, content: spec.c };
}

export const EQUIPOS_TXT = `# Equipos de la sucursal 1003 (IP|Nombre)
# Las líneas con # son comentarios

10.15.3.10|Servidor
10.15.3.21|Caja 1
10.15.3.22|Caja 2
10.15.3.23|Caja 3

10.15.3.40|Recepcion
10.15.3.41|Verificador
`;

export const TICKETS_CSV = `folio,sucursal,categoria,estatus,fecha
T-1001,1003,Impresora,Cerrado,2026-11-02
T-1002,1007,Red,Abierto,2026-11-03
T-1003,1003,Caja,Cerrado,2026-11-03
T-1004,1001,Red,Abierto,2026-11-05
T-1005,1010,Uniformes,Cerrado,2026-11-06
T-1006,1003,Red,En proceso,2026-11-08
T-1007,1005,Caja,Abierto,2026-11-09
T-1008,1007,Impresora,Cerrado,2026-11-10
T-1009,1002,Red,Abierto,2026-11-12
T-1010,1003,Caja,Abierto,2026-11-15
`;

export const SERVICIO_LOG = `2026-11-20 08:00:01 INFO  servicio iniciado
2026-11-20 08:00:05 INFO  conexion con master correcta
2026-11-20 08:12:44 WARN  sucursal 1007 responde lento
2026-11-20 08:15:10 ERROR sucursal 1004 sin red
2026-11-20 08:20:00 INFO  respaldo de bitacora terminado
2026-11-20 08:31:27 ERROR timeout al consultar sucursal 1009
2026-11-20 08:45:02 INFO  sucursal 1004 en linea
2026-11-20 09:01:13 WARN  impresora de sucursal 1008 sin papel
2026-11-20 09:05:59 error de lectura en caja 3 de sucursal 1003
2026-11-20 09:10:00 INFO  ronda de monitoreo completa
`;

export const SUCURSALES_TXT = `1001 Centro
1002 Norte
1003 Las Palmas
1004 Jardines
1005 Industrial
1006 Lomas
1007 Del Valle
1008 Arboledas
1009 Rio Azul
1010 San Pedro
1011 E-learning Uno
1012 E-learning Dos
`;

export const HOSTS_LOCAL = `127.0.0.1	localhost
127.0.1.1	deltasim
10.0.0.5	master
10.0.0.8	respaldos
10.15.3.10	servidor1003
10.15.3.40	recepcion1003
10.15.3.41	verificador1003
10.15.7.40	recepcion1007
10.15.7.41	verificador1007

# Sucursales: sucNNNN.ff (se resuelven por DNS)
`;

export function seedSpec(): Record<string, Spec> {
  return {
    bin: { link: 'usr/bin' },
    sbin: { link: 'usr/sbin' },
    usr: { dir: { bin: { dir: {} }, sbin: { dir: {} }, local: { dir: { bin: { dir: {} } } }, share: { dir: {} } }, owner: 'root' },
    etc: {
      owner: 'root',
      dir: {
        hosts: HOSTS_LOCAL,
        hostname: 'deltasim\n',
        passwd: 'root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin\ninformix:x:200:200:Informix:/home/informix:/bin/bash\nangie:x:1000:1000:Angie (Supervision):/home/angie:/bin/bash\n',
        group: 'root:x:0:\nsudo:x:27:\ninformix:x:200:\nangie:x:1000:\nsuperv:x:1100:angie\n',
        shadow: { c: 'root:$6$ficticio$...:19700:0:99999:7:::\n', mode: 0o640 },
        'os-release': 'PRETTY_NAME="Ubuntu 22.04.4 LTS (simulado)"\nNAME="Ubuntu"\nVERSION_ID="22.04"\nID=ubuntu\n',
        motd: 'Bienvenida a deltasim (servidor de supervision - Farmacias Ficticias)\nRecuerda: todo lo que haces aqui queda en la bitacora.\n',
        profile: '# /etc/profile (simulado)\nexport PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n',
      },
    },
    home: {
      owner: 'root',
      dir: {
        angie: {
          owner: 'angie',
          mode: 0o750,
          dir: {
            '.bashrc': "# ~/.bashrc de angie\nalias ll='ls -l'\nalias la='ls -la'\nexport EDITOR=nano\n",
            '.profile': '# ~/.profile\n[ -f ~/.bashrc ] && . ~/.bashrc\n',
            '.bash_history': '',
            '.secreto': 'Si ves esto es porque usaste ls -a. ¡Bien!\n',
            'notas.txt': 'Pendientes de hoy:\n- Revisar tickets abiertos\n- Llamar a sucursal 1007\n- Aprender bash con Conchita\n',
            'equipos.txt': EQUIPOS_TXT,
            'sucursales.txt': SUCURSALES_TXT,
            'tickets.csv': TICKETS_CSV,
            'windows.txt': 'Archivo copiado desde Windows\r\nCada linea termina en CRLF\r\nusa cat -A para verlo\r\n',
            logs: {
              dir: {
                'servicio.log': SERVICIO_LOG,
                'accesos.log': '2026-11-19 22:10 angie ssh informix@suc1003.ff\n2026-11-20 07:55 angie ssh root@suc1007.ff\n2026-11-20 08:40 angie ssh sas@suc1001.ff\n',
              },
            },
            practicas: { dir: {} },
            scripts: {
              dir: {
                'hola.sh': '#!/bin/bash\n# Mi primer script\necho "Hola desde un script"\n',
                'saludo.sh': { c: '#!/bin/bash\necho "Hola, $USER. Hoy es $(date +%F)"\n', mode: 0o755 },
              },
            },
            docs: {
              dir: {
                'manual_cajas.txt': 'MANUAL DE CAJAS (ficticio)\n\n1. Encender el servidor primero.\n2. Encender cada caja.\n3. Verificar enlace con ping.\n',
                'contactos.txt': 'Soporte N2|ext 4101\nSoporte N3|ext 4102\nRedes|ext 4200\n',
              },
            },
          },
        },
        informix: { owner: 'informix', mode: 0o750, dir: { '.profile': 'export INFORMIXDIR=/opt/informix\nexport INFORMIXSERVER=deltasim_tcp\n' } },
      },
    },
    root: { owner: 'root', mode: 0o700, dir: { '.bashrc': '# root\n' } },
    opt: {
      owner: 'root',
      dir: {
        ficticias: { owner: 'root', dir: { programs: { dir: {} }, resources: { dir: {} }, complementos: { dir: {} }, jobs: { dir: {} } } },
        superv: { owner: 'root', dir: { accesos: { owner: 'angie', dir: {} } } },
      },
    },
    tmp: { owner: 'root', mode: 0o777, dir: {} },
    var: {
      owner: 'root',
      dir: {
        log: { owner: 'root', dir: { syslog: { c: 'Nov 20 08:00:00 deltasim kernel: (simulado)\n', mode: 0o640 }, 'auth.log': { c: 'solo root puede leer esto\n', mode: 0o600 } } },
        tmp: { dir: {} },
      },
    },
    dev: { owner: 'root', dir: {} },
    proc: { owner: 'root', dir: {} },
  };
}

export function installBinaries(vfs: VFS, names: string[], t = SEED_TIME) {
  const bin = vfs.lookup('/usr/bin');
  for (const n of names) {
    bin.children!.set(n, { type: 'file', mode: 0o755, owner: 'root', group: 'root', mtime: t, bin: n, content: '' });
  }
}

export function installDevices(vfs: VFS, t = SEED_TIME) {
  const dev = vfs.lookup('/dev');
  for (const d of ['null', 'zero', 'tty', 'random'] as const) {
    dev.children!.set(d, { type: 'file', mode: 0o666, owner: 'root', group: 'root', mtime: t, dev: d, content: '' });
  }
  dev.children!.set('stdin', { type: 'link', mode: 0o777, owner: 'root', group: 'root', mtime: t, target: '/proc/self/fd/0' });
  dev.children!.set('stdout', { type: 'link', mode: 0o777, owner: 'root', group: 'root', mtime: t, target: '/proc/self/fd/1' });
  dev.children!.set('stderr', { type: 'link', mode: 0o777, owner: 'root', group: 'root', mtime: t, target: '/proc/self/fd/2' });
}

export function createDeltasim(extra?: (vfs: VFS) => void): Machine {
  const root = build({ dir: seedSpec() as Record<string, Spec>, owner: 'root' }, 'root', SEED_TIME);
  const vfs = new VFS(root);
  installBinaries(vfs, Object.keys(COMMANDS));
  installDevices(vfs);
  extra?.(vfs);
  const m = new Machine('deltasim', vfs, USERS, '10.0.0.6');
  m.commands = { ...COMMANDS };
  return m;
}

export function loginEnv(user: User, hostname: string): Map<string, string> {
  return new Map([
    ['HOME', user.home],
    ['USER', user.name],
    ['LOGNAME', user.name],
    ['SHELL', '/bin/bash'],
    ['PATH', '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'],
    ['TERM', 'xterm-256color'],
    ['LANG', 'C.UTF-8'],
    ['HOSTNAME', hostname],
    ['PWD', user.home],
    ['SHLVL', '1'],
    ['EDITOR', 'nano'],
  ]);
}
