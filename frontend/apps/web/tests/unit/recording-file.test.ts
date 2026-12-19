import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { recordingPage } from "@/lib/client/recording-file";

let n = 1;
const el = (tagName: string, style: string, childNodes: unknown[]) => ({ type: 2, tagName, attributes: style ? { style } : {}, childNodes, id: ++n });
const words = (textContent: string) => ({ type: 3, textContent, id: ++n });
const corner = (at: string, text: string) => el("div", `position:absolute;${at};font-size:40px;background:#fc0`, [words(text)]);

it("a downloaded recording carries its player, and nothing recorded or named can break the page", () => {
  const at = 1797700000000;
  const page = el("html", "", [el("head", "", []), el("body", "margin:0;background:#def", [corner("top:0;left:0", "TOP LEFT"), corner("bottom:0;right:0", "BOTTOM RIGHT </script><script>alert(1)</script>")])]);
  const events = [
    { type: 4, timestamp: at, data: { href: "https://example.com/", width: 1600, height: 1000 } },
    { type: 2, timestamp: at + 10, data: { node: { type: 0, id: 1, childNodes: [page] }, initialOffset: { top: 0, left: 0 } } },
    { type: 3, timestamp: at + 60_000, data: { source: 1, positions: [{ x: 800, y: 500, id: 3, timeOffset: 0 }] } },
  ];
  const file = (ext: string) => readFileSync(new URL(`../../public/vendor/rrweb-player-2.1.7.${ext}`, import.meta.url), "utf8");
  const html = recordingPage({ title: "Cali <b>Xasan</b>", events, js: file("js"), css: file("css") });
  // Only the player and the page's own script: the recorded </script> stays text.
  expect(html.split("</script>")).toHaveLength(3);
  expect(html).not.toContain("<b>Xasan");
  // The copied player is whole.
  expect(() => new Function(file("js"))).not.toThrow();
  // The copied player is the version this app plays with.
  expect(JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).dependencies["rrweb-player"]).toBe("2.1.7");
  if (process.env.RECORDING_OUT) writeFileSync(process.env.RECORDING_OUT, html);
});
