import { expect, it } from "@effect/vitest";

import { appBundleOf } from "./HeliosAppUpdate.ts";

it("finds the app bundle only for a packaged macOS app's own executable", () => {
  expect(appBundleOf("/Applications/Helios.app/Contents/MacOS/Helios")).toBe(
    "/Applications/Helios.app",
  );
  expect(appBundleOf("/Users/me/.volta/tools/image/node/26.13.1/bin/node")).toBeNull();
  expect(appBundleOf("/Applications/Helios.app/Contents/Frameworks/Helper.app/x")).toBeNull();
});
