// Node's type stripper loads the test entry, but it does not resolve
// extensionless imports inside those files. Next does. This hook is test-only.
import { register } from "node:module";

register("./resolve-ts-extension.mjs", import.meta.url);
