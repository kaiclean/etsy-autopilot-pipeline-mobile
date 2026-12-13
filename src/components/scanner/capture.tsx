"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Aperture,
  Camera,
  SwitchCamera,
  Images,
  Flashlight,
  ChevronLeft,
  ChevronRight,
  History,
  ScanLine,
  LoaderCircle,
  Trash2,
  ShieldCheck,
  RotateCcw,
} from "lucide-react";
import { Panel } from "@/components/common";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { describe, inputClass } from "./shared";
import type { Scan } from "@/db/schema";

type Shot = { file: File; url: string };
const sequence = ["Main view", "Back", "Side", "Hallmark", "Detail", "Size"];
function prepare(file: File): Promise<File> {
  if (file.size <= 1400000 || !/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) || !window.createImageBitmap)
    return Promise.resolve(file);
  return createImageBitmap(file, { imageOrientation: "from-image" })
    .then((bitmap) => {
      const canvas = document.createElement("canvas");
      const factor = Math.min(1, 2800 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * factor);
      canvas.height = Math.round(bitmap.height * factor);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      return new Promise<File>((resolve) =>
        canvas.toBlob((b) => resolve(b ? new File([b], "product.jpg", { type: b.type }) : file), "image/jpeg", 0.91),
      );
    })
    .catch(() => file);
}

export function Capture({
  language,
  provider,
  existing,
}: {
  language: "en" | "de";
  provider: string;
  existing?: { id: string; revision: number; count: number; notes: string };
}) {
  const router = useRouter();
  const [lang, setLang] = useState(language);
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [shots, setShots] = useState<Shot[]>([]);
  const [index, setIndex] = useState(0);
  const [message, setMessage] = useState("");
  const [phase, setPhase] = useState("");
  const [duplicate, setDuplicate] = useState("");
  const [consent, setConsent] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [live, setLive] = useState(false);
  const [front, setFront] = useState(false);
  const [flash, setFlash] = useState(false);
  const [torch, setTorch] = useState(false);
  const [fallback, setFallback] = useState(false);
  const stream = useRef<MediaStream | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const native = useRef<HTMLInputElement>(null);
  const replace = useRef<number | null>(null);
  const request = useRef<XMLHttpRequest | null>(null);
  const active = useRef(false);
  const generation = useRef(0);
  const urls = useRef(new Set<string>());
  const separate = useRef<string | undefined>(undefined);
  const count = existing?.count ?? 0;
  const full = shots.length + count === 6;
  const cloud = !["mock", "mock-template", "box", "ollama-local"].includes(provider);
  function stop() {
    generation.current++;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setLive(false);
    setFlash(false);
    setTorch(false);
  }
  useEffect(() => {
    const pool = urls.current;
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", stop);
      stop();
      request.current?.abort();
      active.current = false;
      pool.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);
  async function camera(facing = false, retake = false) {
    replace.current = retake ? index : null;
    stop();
    setMessage("");
    if (fallback || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      native.current?.click();
      return;
    }
    const token = generation.current;
    try {
      const opened = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: facing ? "user" : "environment" },
          width: { ideal: 2560 },
          height: { ideal: 1920 },
        },
      });
      if (token !== generation.current) {
        opened.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = opened;
      setLive(true);
      setFront(facing);
      const caps = opened.getVideoTracks()[0].getCapabilities?.() as { torch?: boolean } | undefined;
      setTorch(!!caps?.torch);
      video.current!.srcObject = opened;
      await video.current!.play();
    } catch {
      if (token === generation.current) {
        stop();
        setFallback(true);
        setMessage("Live camera unavailable. Use Take Photo for your device camera or upload from Gallery.");
      }
    }
  }
  async function toggleFlash() {
    try {
      await stream
        .current!.getVideoTracks()[0]
        .applyConstraints({ advanced: [{ torch: !flash } as MediaTrackConstraintSet] });
      setFlash(!flash);
    } catch {
      setTorch(false);
      setMessage("Flash unavailable on this camera.");
    }
  }
  function update(next: Shot[], selected: number) {
    setShots(next);
    setIndex(Math.max(0, Math.min(selected, next.length - 1)));
    setDuplicate("");
    separate.current = undefined;
    setMessage("");
    for (const s of shots)
      if (!next.includes(s)) {
        URL.revokeObjectURL(s.url);
        urls.current.delete(s.url);
      }
  }
  function add(files: File[]) {
    stop();
    if (!files.length) return;
    const slot = replace.current;
    replace.current = null;
    if (files.length + count + shots.length - (slot === null ? 0 : 1) > 6) {
      setMessage("Select up to six photos in total.");
      return;
    }
    if (files.some((f) => f.size > 20000000)) {
      setMessage("Export a smaller photo before uploading (20 MB device limit).");
      return;
    }
    const next = [...shots];
    const added = files.map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      return { file, url };
    });
    next.splice(slot ?? shots.length, slot === null ? 0 : 1, ...added);
    update(next, slot ?? shots.length);
    if (automatic && (!cloud || consent)) void analyze(next);
  }
  function snap() {
    const v = video.current!;
    if (!v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    canvas.toBlob(
      (b) =>
        b
          ? add([new File([b], "capture.jpg", { type: "image/jpeg" })])
          : setMessage("Capture failed. Try the gallery."),
      "image/jpeg",
      0.95,
    );
  }
  function move(to: number) {
    const next = [...shots];
    next.splice(to, 0, ...next.splice(index, 1));
    update(next, to);
  }
  function cancel() {
    active.current = false;
    request.current?.abort();
    setPhase("");
    setMessage("Cancelled. If upload finished, check History before retrying.");
  }
  async function analyze(items: Shot[], override = false) {
    if (active.current || !items.length) return;
    if (navigator.onLine === false) {
      setMessage("You’re offline. Your photos are here. Reconnect and retry.");
      return;
    }
    active.current = true;
    stop();
    setMessage("");
    setPhase("Preparing photos");
    const start = performance.now();
    const xhr = new XMLHttpRequest();
    request.current = xhr;
    try {
      if (override) separate.current ??= crypto.randomUUID();
      const data = new FormData();
      data.append(
        "info",
        JSON.stringify({
          language: lang,
          notes,
          consent,
          separate: separate.current,
          append: existing?.id,
          revision: existing?.revision,
        }),
      );
      let size = 0;
      for (const shot of items) {
        const file = await prepare(shot.file);
        if (!active.current || request.current !== xhr) return;
        size += file.size;
        data.append("photo", file);
      }
      if (size > 9 * 1024 * 1024 - 8192)
        throw new Error("Select fewer or smaller photos. Keep each batch under 9 MiB.");
      const upload = performance.now();
      let uploadMs = 0;
      setPhase("Uploading private photos");
      const result = await new Promise<{ scan?: Scan; duplicate?: string; cached?: boolean }>((resolve, reject) => {
        xhr.open("POST", "/api/scanner/analyze");
        xhr.responseType = "json";
        xhr.timeout = 195000;
        xhr.upload.onload = () => {
          uploadMs = Math.round(performance.now() - upload);
          setPhase(
            provider === "box"
              ? "Preparing for your Mac"
              : provider.startsWith("mock")
                ? "Preparing a demo listing"
                : "Identifying product, extracting visible characteristics and generating listing",
          );
        };
        xhr.onload = () =>
          xhr.status === 200 && xhr.response
            ? resolve(xhr.response)
            : reject(new Error(xhr.response?.error ?? "Upload failed. Check the file size or sign in again."));
        xhr.onabort = () => reject(new Error("Cancelled."));
        xhr.ontimeout = xhr.onerror = () => reject(new Error("Connection interrupted. Check History, then retry."));
        xhr.send(data);
      });
      if (result.cached && !existing && !separate.current) {
        setDuplicate(result.scan!.id);
        setPhase("");
        active.current = false;
        return;
      }
      if (result.duplicate) {
        setDuplicate(result.duplicate);
        setPhase("");
        active.current = false;
        return;
      }
      const scan = result.scan!;
      setPhase(provider === "box" ? "Opening queued scan" : "Preparing draft");
      try {
        performance.measure("scanner capture to response", {
          start,
          detail: {
            uploadMs,
            preparationMs: Math.round(upload - start),
            totalMs: Math.round(performance.now() - start),
          },
        });
      } catch {
        /* Older Safari lacks measure options. The scan is already saved. */
      }
      if (existing) {
        update([], 0);
        router.refresh();
        setPhase("");
        active.current = false;
      } else router.push("/scanner/" + scan.id);
    } catch (e) {
      if (active.current && request.current === xhr) {
        setMessage(describe(e));
        active.current = false;
        setPhase("");
      }
    }
  }
  return (
    <div className={cn("grid gap-4", !existing && "md:grid-cols-[1.15fr_1fr]")}>
      <Panel className="overflow-hidden self-start">
        <div className="relative bg-muted aspect-[4/3] flex flex-col items-center justify-center overflow-hidden">
          <video ref={video} playsInline muted autoPlay className={cn("size-full object-contain", !live && "hidden")} />
          {!live &&
            (shots[index] ? (
              <Image unoptimized fill className="object-contain" src={shots[index].url} alt={"Photo " + (index + 1)} />
            ) : (
              <>
                <div className="absolute inset-6 border border-dashed border-primary/35 rounded-3xl bg-gradient-to-tr from-primary/10 to-transparent" />
                <div className="relative flex flex-col items-center gap-2">
                  <span className="rounded-full p-4 bg-primary/15 text-primary">
                    <ScanLine size={34} />
                  </span>
                  <strong>Frame one item</strong>
                  <p className="text-sm text-muted-foreground">Use daylight and a plain background</p>
                </div>
              </>
            ))}
          {live && (
            <div className="absolute top-3 right-3 flex gap-2">
              <Button
                className="size-11"
                aria-label="Switch camera"
                onClick={() => camera(!front, replace.current !== null)}
              >
                <SwitchCamera />
              </Button>
              {torch && (
                <Button className="size-11" aria-label="Toggle flash" aria-pressed={flash} onClick={toggleFlash}>
                  <Flashlight />
                </Button>
              )}
            </div>
          )}
        </div>
        <input
          aria-label="Native camera"
          ref={native}
          hidden
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            add(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <input
          aria-label="Gallery"
          ref={gallery}
          hidden
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            add(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <div className="p-3 space-y-3">
          {!!shots.length && !live && (
            <>
              <div className="flex gap-2 overflow-x-auto">
                {shots.map((s, i) => (
                  <button
                    className={cn(
                      "relative size-14 shrink-0 overflow-hidden rounded-lg border-2",
                      index === i ? "border-primary" : "border-transparent",
                    )}
                    aria-label={"View photo " + (i + 1)}
                    key={s.url}
                    onClick={() => setIndex(i)}
                  >
                    <Image unoptimized fill src={s.url} alt="" className="object-cover" />
                  </button>
                ))}
              </div>
              {!phase && (
                <div className="flex flex-wrap gap-1 items-center">
                  <Button
                    variant="ghost"
                    className="size-11"
                    disabled={!index}
                    aria-label="Move earlier"
                    onClick={() => move(index - 1)}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    variant="ghost"
                    className="size-11"
                    disabled={index === shots.length - 1}
                    aria-label="Move later"
                    onClick={() => move(index + 1)}
                  >
                    <ChevronRight />
                  </Button>
                  {!existing && (
                    <Button variant="ghost" className="min-h-11" disabled={!index} onClick={() => move(0)}>
                      {index ? "Set primary" : "Primary"}
                    </Button>
                  )}
                  <Button variant="ghost" className="min-h-11" onClick={() => camera(false, true)}>
                    <RotateCcw />
                    Retake
                  </Button>
                  <Button
                    variant="destructive"
                    className="size-11"
                    aria-label="Remove photo"
                    onClick={() =>
                      update(
                        shots.filter((_, i) => i !== index),
                        index,
                      )
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
              )}
            </>
          )}
          {!phase && (
            <div className="flex flex-wrap gap-2">
              <Button className="flex-1 min-h-12" disabled={full && !live} onClick={() => (live ? snap() : camera())}>
                <Camera />
                Take Photo
              </Button>
              {live ? (
                <Button variant="outline" className="min-h-12" onClick={stop}>
                  Close camera
                </Button>
              ) : (
                <Button
                  variant="outline"
                  className="flex-1 min-h-12"
                  disabled={full}
                  onClick={() => {
                    stop();
                    replace.current = null;
                    gallery.current?.click();
                  }}
                >
                  <Images />
                  Upload from Gallery
                </Button>
              )}
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            {count + shots.length} / 6 photos ·{" "}
            {full ? "All views added" : "Suggested next view · " + sequence[count + shots.length]}
          </p>
        </div>
      </Panel>
      <Panel className="p-4 self-start space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck size={18} className="text-primary" />
          {cloud
            ? "Cloud vision · consent required"
            : provider === "box"
              ? "Private upload · Mac inference"
              : provider === "ollama-local"
                ? "Local vision"
                : "Demo · example ring, no recognition"}
        </div>
        {!existing && (
          <>
            <label className="block text-sm">
              Seller notes <span className="text-muted-foreground">· optional</span>
              <textarea
                className={inputClass}
                maxLength={2000}
                disabled={!!phase}
                rows={3}
                value={notes}
                placeholder="Known materials, size or condition…"
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            <label className="flex items-center justify-between text-sm">
              Listing language
              <select
                disabled={!!phase}
                className="rounded-xl border min-h-11 bg-background px-3 text-base"
                value={lang}
                onChange={(e) => setLang(e.target.value as typeof lang)}
              >
                <option value="en">English</option>
                <option value="de">Deutsch</option>
              </select>
            </label>
          </>
        )}
        {cloud && (
          <label className="flex gap-3 items-center min-h-11 text-sm">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            Allow {provider} to receive these photos and notes for paid inference
          </label>
        )}
        <label className="flex gap-3 items-center min-h-11 text-sm">
          <input
            type="checkbox"
            className="size-5 accent-primary"
            checked={automatic}
            onChange={(e) => setAutomatic(e.target.checked)}
          />
          Analyze automatically after capture
        </label>
        {message && (
          <p role="alert" className="text-sm text-warning">
            {message}
          </p>
        )}
        {duplicate && (
          <div className="space-y-2 text-sm">
            <p>This photo matches an earlier scan.</p>
            <Link className="inline-flex gap-1 items-center text-primary min-h-11" href={"/scanner/" + duplicate}>
              <History size={16} />
              Open existing scan
            </Link>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={!!phase || (cloud && !consent)}
              onClick={() => analyze(shots, true)}
            >
              Separate item
            </Button>
          </div>
        )}
        {phase ? (
          <div role="status" className="space-y-3">
            <p className="text-sm">
              <LoaderCircle size={18} className="animate-spin inline mr-2" />
              {phase}
            </p>
            <Button className="min-h-11 w-full" variant="outline" onClick={cancel}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            className="w-full min-h-12"
            disabled={!shots.length || live || (cloud && !consent) || !!duplicate}
            onClick={() => analyze(shots)}
          >
            <Aperture />
            Analyze Product
          </Button>
        )}
        <p className="text-xs text-muted-foreground">
          One photo is enough. Add up to five more for details, markings and scale. Nothing will be published.
        </p>
      </Panel>
    </div>
  );
}
