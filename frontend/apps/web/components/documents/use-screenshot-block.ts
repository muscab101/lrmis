"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Asked once per page load: whether the screenshot block is on (Settings: security.screenshot_block).
let asked: Promise<boolean> | null = null;
let known = true;
const ask = () =>
  (asked ??= Promise.resolve(createClient().rpc("screenshot_block_on")).then(
    (r) => (known = r.data !== false),
    () => (known = true),
  ));

/** The switch as last read (on until read), for event handlers like a blocked right-click. */
export function screenshotBlockNow() {
  void ask();
  return known;
}

/** Whether screenshots should be blocked here. On until the setting says otherwise. */
export function useScreenshotBlock() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    let live = true;
    void ask().then((v) => live && setOn(v));
    return () => {
      live = false;
    };
  }, []);
  return on;
}
