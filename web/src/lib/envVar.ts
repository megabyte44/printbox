/** Reads config `name`, preferring `PB_<name>` (when non-empty) over the plain name. */
export function envVar(name: string): string | undefined {
  const prefixed = process.env["PB_" + name];
  return prefixed ? prefixed : process.env[name] || undefined;
}
