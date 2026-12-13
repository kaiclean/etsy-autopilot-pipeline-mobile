"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { json } from "./shared";

export function MacSetup() {
  const [status, setStatus] = useState("");
  async function download() {
    setStatus("Preparing…");
    try {
      const response = await fetch("/api/scanner/mac-download", json({}));
      if (!response.ok || !response.headers.has("content-disposition")) throw new Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = "autopilot-mac.mjs";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setStatus("Run the downloaded file on your Mac. Keep it private.");
    } catch {
      setStatus("Sign in again on your Mac over HTTPS, then retry.");
    }
  }
  return (
    <details className="mb-4 rounded-2xl border bg-card px-4 text-sm">
      <summary className="py-3.5 cursor-pointer font-medium">Connect your Mac · scans wait until connected</summary>
      <div className="space-y-3 pb-4">
        <p>
          On your Mac, open Ollama with a local vision model installed. Use Node.js 22 or newer. Download the worker
          here for the selected shop.
        </p>
        <Button variant="outline" className="min-h-11" onClick={download}>
          Download Mac worker
        </Button>
        <p role="status">{status}</p>
        <p>Run this in Terminal and keep it open.</p>
        <code className="block rounded-lg bg-muted p-3 break-all">node ~/Downloads/autopilot-mac.mjs</code>
        <p className="text-muted-foreground">
          The file gives access to queued photos and notes for seven days. Never share it. Replace it with a fresh
          download when it expires. Photos stay in private hosted storage. Your Mac runs the AI.
        </p>
      </div>
    </details>
  );
}
