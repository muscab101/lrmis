/** rrweb-player as plain files, so a downloaded recording can carry its own player (public/vendor). */
const PLAYER = "/vendor/rrweb-player-2.1.7";

const text = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return res.text();
};

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The events as they can sit inside a <script>: nothing recorded on a page can end it. */
export const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

/** One page holding a recording and its player: opens in any browser, without LRMIS or an internet connection. */
export function recordingPage({ title, events, js, css }: { title: string; events: unknown[]; js: string; css: string }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${css}
html, body { margin: 0; height: 100%; background: #111827; color: #fff; font-family: system-ui, sans-serif }
body { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 12px; box-sizing: border-box; overflow: hidden }
h1 { margin: 0; font-size: 15px; font-weight: 600 }
#player { color: #171717 }</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<div id="player"></div>
<script>${js}</script>
<script>
var size = function () { return { width: innerWidth - 24, height: Math.max(innerHeight - 140, 160) }; };
var player = new rrwebPlayer.Player({ target: document.getElementById("player"), props: Object.assign({ events: ${scriptJson(events)}, autoPlay: true, skipInactive: true, speedOption: [1, 2, 4, 8] }, size()) });
addEventListener("resize", function () { player.$set(size()); setTimeout(function () { player.triggerResize(); }, 50); });
</script>
</body>
</html>
`;
}

/** Saves a recording on this computer. */
export async function downloadRecording({ title, fileName, events }: { title: string; fileName: string; events: unknown[] }) {
  const [js, css] = await Promise.all([text(`${PLAYER}.js`), text(`${PLAYER}.css`)]);
  const url = URL.createObjectURL(new Blob([recordingPage({ title, events, js, css })], { type: "text/html" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
