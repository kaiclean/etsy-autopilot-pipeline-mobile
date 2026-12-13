import sharp from "sharp";
import { createHash } from "node:crypto";
import { ScanError } from "./contracts";
export const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
export async function preparePhoto(file: File) {
  if (file.size > 8 * 1024 * 1024) throw new ScanError("size", 413);
  const b = Buffer.from(await file.arrayBuffer());
  const signature = b.subarray(0, 12).toString("hex");
  const type = signature.startsWith("ffd8ff")
    ? "jpeg"
    : signature.startsWith("89504e470d0a1a0a")
      ? "png"
      : /^52494646.{8}57454250/.test(signature)
        ? "webp"
        : /^.{8}66747970/.test(signature) && /^(heic|heix|hevc|hevx|mif1|msf1)$/.test(b.toString("ascii", 8, 12))
          ? "heif"
          : null;
  if (
    !type ||
    (file.type &&
      file.type !== "application/octet-stream" &&
      file.type !== "image/" + type &&
      !(type === "heif" && file.type === "image/heic"))
  )
    throw new ScanError("format");
  try {
    const pipeline = sharp(b, { limitInputPixels: 50000000, failOn: "warning" });
    const meta = await pipeline.metadata();
    if (meta.format !== type || (meta.pages ?? 1) > 1) throw new ScanError("format");
    const quality = Number(process.env.SCANNER_JPEG_QUALITY);
    const clean = pipeline.rotate().flatten({ background: "#fff" }).toColourspace("srgb");
    const original = await clean.clone().jpeg({ quality: 96, chromaSubsampling: "4:4:4" }).toBuffer();
    const resize = (n: number) => clean.clone().resize(n, n, { fit: "inside", withoutEnlargement: true });
    const analysis = await resize(1600)
      .jpeg({
        quality: Number.isInteger(quality) && quality >= 70 && quality <= 98 ? quality : 90,
        chromaSubsampling: "4:4:4",
      })
      .toBuffer();
    const thumbnail = await resize(360).jpeg({ quality: 82 }).toBuffer();
    const fingerprint = hash(await resize(256).raw().toBuffer());
    return { original, analysis, thumbnail, fingerprint };
  } catch (e) {
    throw new ScanError(e instanceof Error && /pixel limit/i.test(e.message) ? "size" : "format");
  }
}
