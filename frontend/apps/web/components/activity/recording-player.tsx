"use client";

import { Button } from "@dhulka/ui/button";
import { Download, LoaderCircle, Play, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "rrweb-player/dist/style.css";
import { recordingPiecesAction } from "@/app/[locale]/(admin)/admin/activity/actions";
import { downloadRecording } from "@/lib/client/recording-file";

type Events = { timestamp: number }[];
/** What is used of the player (its own types leave out the first two). */
type PlayerHandle = { $set: (props: object) => void; $destroy: () => void; triggerResize: () => void };

// Under the picture: the player's own bar with the time line and buttons.
const CONTROLS = 80;

async function loadPiece(url: string): Promise<unknown[]> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(String(res.status));
  const text = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).text();
  return JSON.parse(text) as unknown[];
}

async function loadEvents(id: string): Promise<Events> {
  const r = await recordingPiecesAction({ id });
  if (!r.ok) throw new Error(r.error.code);
  // A few at a time: a recording can have many pieces.
  const parts: unknown[][] = [];
  for (let i = 0; i < r.data.length; i += 6) {
    parts.push(...(await Promise.all(r.data.slice(i, i + 6).map(loadPiece))));
  }
  return (parts.flat() as Events).sort((a, b) => a.timestamp - b.timestamp);
}

/** Plays one recording back, like a video, over the whole window; or saves it as a file. */
export function RecordingPlayer({ id, title, fileName }: { id: string; title: string; fileName: string }) {
  const t = useTranslations("staffActivity");
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "short" | "failed">("loading");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // A place at the end of the player's own buttons, after full screen: the download icon goes there.
  const [bar, setBar] = useState<HTMLElement | null>(null);
  // Kept while the player is open, so a download then doesn't load it all again.
  const loaded = useRef<Events | null>(null);

  useEffect(() => {
    if (!open) return;
    let gone = false;
    let player: PlayerHandle | null = null;
    const target = box.current;
    // As large as fits: the whole recorded screen and the player's bar always show.
    const size = () => ({
      width: target?.clientWidth ?? 0,
      height: Math.max((target?.clientHeight ?? 0) - CONTROLS, 120),
    });
    const onResize = () => {
      player?.$set(size());
      setTimeout(() => !gone && player?.triggerResize(), 50);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.fullscreenElement && setOpen(false);
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    setState("loading");
    void (async () => {
      try {
        const events = await loadEvents(id);
        if (gone) return;
        if (events.length < 2) return setState("short");
        loaded.current = events;
        const { default: Player } = await import("rrweb-player");
        if (gone || !target) return;
        player = new Player({
          target,
          props: {
            events: events as never,
            ...size(),
            autoPlay: true,
            skipInactive: true,
            speedOption: [1, 2, 4, 8],
          },
        }) as unknown as PlayerHandle;
        const buttons = target.querySelector(".rr-controller__btns");
        if (buttons) setBar(buttons.appendChild(document.createElement("span")));
        setState("ready");
      } catch {
        if (!gone) setState("failed");
      }
    })();
    return () => {
      gone = true;
      loaded.current = null;
      setBar(null);
      document.body.style.overflow = scroll;
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
      player?.$destroy();
      if (target) target.innerHTML = "";
    };
  }, [open, id]);

  const download = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const events = loaded.current ?? (await loadEvents(id));
      if (events.length < 2) setProblem(t("tooShort"));
      else await downloadRecording({ title, fileName, events });
    } catch {
      setProblem(t("loadFailed"));
    }
    setSaving(false);
  };
  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {problem && !open && (
          <p role="alert" className="text-danger text-xs">
            {problem}
          </p>
        )}
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Play aria-hidden />
          {t("watch")}
        </Button>
        <Button size="sm" variant="outline" loading={saving} onClick={() => void download()}>
          <Download aria-hidden />
          {t("download")}
        </Button>
      </div>
      {/* On the page itself, not inside the card: the card's glass would keep it, cut off, within its own edges. */}
      {open &&
        createPortal(
          <div
            className="rr-block fixed inset-0 z-50 flex flex-col gap-3 bg-black/85 p-3 sm:p-4"
            role="dialog"
            aria-modal
            aria-label={title}
          >
            <div className="flex flex-wrap items-center gap-2">
              <p className="me-auto min-w-0 truncate text-sm font-medium text-white">{title}</p>
              {problem && (
                <p role="alert" className="text-xs text-white">
                  {problem}
                </p>
              )}
              <Button size="sm" variant="outline" autoFocus onClick={() => setOpen(false)}>
                <X aria-hidden />
                {t("close")}
              </Button>
            </div>
            {state !== "ready" && (
              <p className="text-center text-sm text-white">
                {state === "loading" ? t("loading") : state === "short" ? t("tooShort") : t("loadFailed")}
              </p>
            )}
            <div ref={box} className="min-h-0 w-full flex-1 text-neutral-900" />
            {bar &&
              createPortal(
                <button
                  type="button"
                  aria-label={t("download")}
                  title={t("download")}
                  disabled={saving}
                  className="grid size-8 cursor-pointer place-items-center rounded-full hover:bg-[#e0e1fe] disabled:cursor-wait"
                  onClick={() => void download()}
                >
                  {saving ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Download aria-hidden className="size-4" strokeWidth={2.5} />}
                </button>,
                bar,
              )}
          </div>,
          document.body,
        )}
    </>
  );
}
