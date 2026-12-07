// Punto de entrada para Deno Deploy (usa Deno KV como almacén).
import nacl from "npm:tweetnacl@1.0.3";
import { makeHandler } from "./handler.js";

const db = await Deno.openKv();
const kv = {
  get: async (k: Deno.KvKey) => (await db.get(k)).value,
  set: (k: Deno.KvKey, v: unknown) => db.set(k, v),
  delete: (k: Deno.KvKey) => db.delete(k),
};
Deno.serve(makeHandler({ kv, nacl }));
