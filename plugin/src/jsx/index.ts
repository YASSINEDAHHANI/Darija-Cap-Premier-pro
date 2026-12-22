// @include './lib/json2.js'

import { ns } from "../shared/shared";
import * as ppro from "./ppro/ppro";

//@ts-ignore
const host = typeof $ !== "undefined" ? $ : window;

const getAppNameSafely = (): ApplicationName | "unknown" => {
  const compare = (a: string, b: string) => {
    return a.toLowerCase().indexOf(b.toLowerCase()) > -1;
  };
  const exists = (a: any) => typeof a !== "undefined";
  const isBridgeTalkWorking =
    typeof BridgeTalk !== "undefined" &&
    typeof BridgeTalk.appName !== "undefined";

  if (isBridgeTalkWorking) {
    return BridgeTalk.appName;
  } else if (app) {
    //@ts-ignore
    if (exists(app.path)) {
      //@ts-ignore
      const appPath = app.path;
      if (compare(appPath, "premiere")) return "premierepro";
    }
  }
  return "unknown";
};

switch (getAppNameSafely()) {
  case "premierepro":
  case "premiereprobeta":
    host[ns] = ppro;
    break;
}

const empty = {};
export type Scripts = typeof empty & typeof ppro;

type ApplicationName = "premierepro" | "premiereprobeta";
