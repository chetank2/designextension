import type { FrameworkAdapter } from "../types.js";
import { canHandleReact, discoverReactComponents } from "./discover.js";
import { classifyReactComponent } from "./classify.js";

export const reactAdapter: FrameworkAdapter = {
  id: "react",

  canHandle: canHandleReact,

  discoverComponents: discoverReactComponents,

  classify: classifyReactComponent,
};
