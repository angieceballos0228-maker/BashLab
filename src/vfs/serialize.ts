// Guardar y recuperar el sistema de archivos del Laboratorio.
import type { VNode } from './vfs';

type J = Omit<VNode, 'children'> & { children?: Record<string, J> };

export function nodoAJson(n: VNode): J {
  const { children, ...rest } = n;
  const o: J = { ...rest };
  if (children) {
    o.children = {};
    for (const [k, v] of children) o.children[k] = nodoAJson(v);
  }
  return o;
}

export function jsonANodo(o: J): VNode {
  const { children, ...rest } = o;
  const n: VNode = { ...(rest as VNode) };
  if (children) {
    n.children = new Map();
    for (const [k, v] of Object.entries(children)) n.children.set(k, jsonANodo(v));
  }
  return n;
}
