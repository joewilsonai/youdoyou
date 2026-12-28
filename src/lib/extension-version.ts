import { version } from "../../chrome-extension/manifest.json";

/** Private extension builds can explicitly enable the Studio bridge. */
export const EXTENSION_ENABLED = process.env.NEXT_PUBLIC_ENABLE_EXTENSION === "true";
export const EXTENSION_VERSION: string = version;
