import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import QRCode from "react-qr-code";
import { ArrowLeft, Download, Leaf, Printer, QrCode, Utensils } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  buildTableQrUrl,
  FLOOR_TABLES,
  GARDEN_TABLES,
  getQrBaseUrl,
  INDOOR_TABLES,
  isLocalQrUrl,
  type FloorTable,
} from "@/config/floor-plan";
import { getCurrentAdmin, getCurrentKitchen } from "@/lib/auth";

export const Route = createFileRoute("/admin/qr-codes")({
  component: TableQrCodesPage,
});

function downloadTableQrPng(table: FloorTable, url: string) {
  const svgEl = document.getElementById(`qr-svg-${table.id}`);
  if (!svgEl) {
    toast.error(`Could not find QR graphic for ${table.label}.`);
    return;
  }
  const serializer = new XMLSerializer();
  const svgStr = serializer.serializeToString(svgEl);
  const svgBlob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
  const blobUrl = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    const width = 480;
    const height = 580;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      URL.revokeObjectURL(blobUrl);
      return;
    }

    // Crisp white printable card
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = table.zone === "garden" ? "#10b981" : "#ea580c";
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 12, width - 24, height - 24);

    ctx.fillStyle = "#18181b";
    ctx.font = "bold 30px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CafeQ", width / 2, 66);

    ctx.fillStyle = table.zone === "garden" ? "#047857" : "#c2410c";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText(`${table.zone === "garden" ? "Garden" : "Indoor"} · Table ${table.label}`, width / 2, 108);

    ctx.drawImage(img, 70, 136, 340, 340);

    ctx.fillStyle = "#52525b";
    ctx.font = "18px sans-serif";
    ctx.fillText(`Scan to order · ${table.seats} seats`, width / 2, 514);

    ctx.fillStyle = "#71717a";
    ctx.font = "12px monospace";
    ctx.fillText(url.length > 52 ? `${url.slice(0, 49)}...` : url, width / 2, 544);

    URL.revokeObjectURL(blobUrl);
    const pngUrl = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = pngUrl;
    a.download = `cafeq-qr-${table.id}.png`;
    a.click();
    toast.success(`Downloaded QR for Table ${table.label}`);
  };
  img.onerror = () => {
    URL.revokeObjectURL(blobUrl);
    toast.error(`Failed to export PNG for Table ${table.label}.`);
  };
  img.src = blobUrl;
}

function QrCard({ table, baseUrl }: { table: FloorTable; baseUrl: string }) {
  const url = buildTableQrUrl(table.id, baseUrl);
  const isGarden = table.zone === "garden";

  return (
    <article
      data-testid={`qr-card-${table.id}`}
      className={`rounded-2xl border p-4 bg-white text-neutral-900 shadow-sm flex flex-col items-center text-center break-inside-avoid ${
        isGarden ? "border-emerald-400" : "border-amber-400"
      }`}
    >
      <div className="flex items-center gap-1.5 mb-1">
        {isGarden ? (
          <Leaf className="size-3.5 text-emerald-600" aria-hidden="true" />
        ) : (
          <Utensils className="size-3.5 text-amber-600" aria-hidden="true" />
        )}
        <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-600">
          {isGarden ? "Garden Patio" : "Indoor Café"}
        </span>
      </div>

      <h3 className="font-display text-2xl font-bold text-neutral-950">Table {table.label}</h3>
      <p className="text-[11px] text-neutral-500 mb-3">{table.seats} seats · Scan to Order</p>

      <div className="rounded-xl bg-white p-2 border border-neutral-200">
        <QRCode id={`qr-svg-${table.id}`} value={url} size={156} aria-label={`QR code for Table ${table.label}`} />
      </div>

      <p className="mt-2.5 text-[10px] font-mono text-neutral-500 break-all max-w-full">{url}</p>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => downloadTableQrPng(table, url)}
        className="mt-3 w-full print:hidden text-xs border-neutral-300 text-neutral-900 hover:bg-neutral-100"
      >
        <Download className="size-3.5 mr-1.5" aria-hidden="true" />
        Download PNG
      </Button>
    </article>
  );
}

function TableQrCodesPage() {
  const navigate = useNavigate();
  const [authorized, setAuthorized] = useState(false);
  const [baseUrl, setBaseUrl] = useState(() => getQrBaseUrl());
  const [zoneFilter, setZoneFilter] = useState<"all" | "indoor" | "garden">("all");

  useEffect(() => {
    const admin = getCurrentAdmin();
    const kitchen = getCurrentKitchen();
    if (!admin && !kitchen) {
      toast.error("Staff login required to view table QR codes.");
      navigate({ to: "/admin/login" });
      return;
    }
    setAuthorized(true);
  }, [navigate]);

  if (!authorized) return null;

  const tables =
    zoneFilter === "indoor" ? INDOOR_TABLES : zoneFilter === "garden" ? GARDEN_TABLES : FLOOR_TABLES;

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 print:bg-white print:text-neutral-900">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 space-y-6">
        {/* Top Controls (hidden when printing) */}
        <div className="print:hidden space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Button asChild variant="outline" size="sm" className="border-neutral-700 text-neutral-200 bg-transparent hover:bg-neutral-900">
                <Link to="/admin">
                  <ArrowLeft className="size-4 mr-1.5" /> Admin
                </Link>
              </Button>
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold flex items-center gap-2">
                  <QrCode className="size-6 text-amber-400" />
                  Table QR Codes
                </h1>
                <p className="text-xs text-neutral-400">
                  15 unique QR codes (Indoor T1–T10 & Garden G1–G5) synced with the Café Map config.
                </p>
              </div>
            </div>

            <Button onClick={() => window.print()} className="bg-amber-600 hover:bg-amber-500 text-neutral-950 font-semibold">
              <Printer className="size-4 mr-1.5" />
              Print All QR Codes
            </Button>
          </div>

          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/70 p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="qr-base-url" className="text-xs text-neutral-300">
                Website Base URL (from <code className="text-amber-400">BASE_URL</code> / <code className="text-amber-400">VITE_BASE_URL</code>, or live site URL)
              </Label>
              <Input
                id="qr-base-url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://your-cafeq-domain.vercel.app"
                className="bg-neutral-950 border-neutral-700 text-neutral-100 font-mono text-xs"
              />
              {isLocalQrUrl(baseUrl) && (
                <p role="alert" className="text-[11px] text-amber-400">
                  Warning: Phones cannot open <code>localhost</code> links. Replace this with your live hosted URL (e.g. <code>https://your-app.vercel.app</code>) or your computer&apos;s Wi-Fi IP (e.g. <code>http://192.168.x.x:3000</code>) before printing or scanning.
                </p>
              )}
            </div>

            <div className="inline-flex rounded-xl bg-neutral-950 border border-neutral-800 p-1 gap-1 shrink-0">
              {(["all", "indoor", "garden"] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoneFilter(z)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                    zoneFilter === z
                      ? "bg-amber-600 text-neutral-950"
                      : "text-neutral-400 hover:text-neutral-100"
                  }`}
                >
                  {z} {z === "all" ? `(${FLOOR_TABLES.length})` : z === "indoor" ? `(${INDOOR_TABLES.length})` : `(${GARDEN_TABLES.length})`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Print Header */}
        <div className="hidden print:block text-center pb-4 border-b border-neutral-300">
          <h1 className="font-display text-2xl font-bold">CafeQ — Table QR Codes</h1>
          <p className="text-xs text-neutral-600">Scan to open the menu with your table pre-selected ({baseUrl})</p>
        </div>

        {/* QR Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3 gap-4 sm:gap-5">
          {tables.map((t) => (
            <QrCard key={t.id} table={t} baseUrl={baseUrl} />
          ))}
        </div>

        <div className="print:hidden text-center text-xs text-neutral-500 pt-2">
          <Badge variant="outline" className="border-neutral-800 text-neutral-400 font-mono text-[10px]">
            Example: {buildTableQrUrl("G2", baseUrl)}
          </Badge>
        </div>
      </div>
    </div>
  );
}
