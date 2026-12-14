import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// =========================================================
// HTTP boundary POST /api/cron/packing-reminders (Fase 7 #6, scope B, AC12)
// =========================================================
// Membuktikan kontrak HTTP saja — service di-mock penuh (kontrak job dibuktikan
// packing-reminders.db.test.ts pada DB disposable): gerbang CRON_SECRET
// (503/401), penolakan parameter query (endpoint tidak menerima tanggal,
// jumlah, pengguna, atau cabang dari pemanggil), envelope agregat 200, dan
// pemetaan unexpected failure ke 503 tanpa membocorkan error/secret. Tidak
// ada trafik nyata; DB tidak disentuh.

const serviceMock = vi.hoisted(() => ({
  run: vi.fn(),
}));

vi.mock("@/features/packing-reminders/run-packing-reminders-service", () => ({
  runPackingReminders: serviceMock.run,
}));

const logs = vi.hoisted(() => ({ errors: [] as string[] }));

vi.mock("@/lib/logger", async () => {
  const self = await import("@/test-support/route-test");
  return {
    createModuleLogger: () => {
      const logger = self.makeModuleLogger();
      // Jangan menimpa properti Mock<Procedure> - gunakan mockImplementation
      // agar tipe tetap sah.
      logger.error.mockImplementation((message: string) => {
        logs.errors.push(message);
      });
      return logger;
    },
    withRequestContext: self.withRequestContextPassThrough,
    getRequestId: () => null,
    withExecutionContext: self.runWorkPassThrough,
    withDetachedExecutionContext: self.runWorkPassThrough,
  };
});

function cronRequest(options: { secret?: string; query?: string } = {}): NextRequest {
  const url = `http://localhost:3001/api/cron/packing-reminders${
    options.query ? `?${options.query}` : ""
  }`;
  return new NextRequest(url, {
    method: "POST",
    headers: options.secret ? { "x-cron-secret": options.secret } : {},
  });
}

const processedSummary = {
  kind: "processed",
  dayKey: "2026-12-14",
  recipientsTotal: 6,
  processed: 6,
  positive: 3,
  zero: 2,
  skipped: 1,
  remaining: 0,
  completed: true,
  checkedAt: "2026-12-14T01:00:00.000Z",
  durationMs: 42,
};

describe("POST /api/cron/packing-reminders — HTTP contract", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "test-cron-secret";
    serviceMock.run.mockReset();
    logs.errors.length = 0;
  });

  it("503 bila CRON_SECRET belum dikonfigurasi (tidak membuka trigger publik)", async () => {
    const previous = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;
    try {
      const { POST } = await import("./route");
      const response = await POST(cronRequest({ secret: "anything" }));
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body.success).toBe(false);
      expect(serviceMock.run).not.toHaveBeenCalled();
    } finally {
      process.env.CRON_SECRET = previous;
    }
  });

  it("401 tanpa header secret atau dengan secret salah", async () => {
    const { POST } = await import("./route");

    const missing = await POST(cronRequest());
    expect(missing.status).toBe(401);
    const missingBody = await missing.json();
    expect(missingBody.success).toBe(false);

    const wrong = await POST(cronRequest({ secret: "incorrect-secret" }));
    expect(wrong.status).toBe(401);
    const wrongBody = await wrong.json();
    expect(wrongBody.success).toBe(false);
    expect(wrongBody.error).not.toContain("incorrect-secret");
    expect(serviceMock.run).not.toHaveBeenCalled();
  });

  it("400 bila pemanggil membawa parameter query — endpoint tidak menerima tanggal/jumlah/pengguna/cabang", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      cronRequest({ secret: "test-cron-secret", query: "date=2026-12-14" })
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(serviceMock.run).not.toHaveBeenCalled();
  });

  it("400 bila pemanggil mengirim body input asing - endpoint tidak menerima payload apa pun", async () => {
    const { POST } = await import("./route");
    const request = new NextRequest(
      "http://localhost:3001/api/cron/packing-reminders",
      {
        method: "POST",
        headers: {
          "x-cron-secret": "test-cron-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ date: "2026-12-14", count: 5, branch: "jkt" }),
      }
    );
    const response = await POST(request);
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(serviceMock.run).not.toHaveBeenCalled();
  });

  it("200 dengan envelope agregat sukses; service dipanggil sekali dengan satu waktu server", async () => {
    serviceMock.run.mockResolvedValueOnce(processedSummary);
    const { POST } = await import("./route");
    const response = await POST(cronRequest({ secret: "test-cron-secret" }));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ success: true, ...processedSummary });
    expect(serviceMock.run).toHaveBeenCalledTimes(1);
    const [now, options] = serviceMock.run.mock.calls[0];
    expect(now).toBeInstanceOf(Date);
    // Route tidak menyuntik database/clock/limit apa pun dari pemanggil.
    expect(options).toBeUndefined();
  });

  it("200 juga untuk hasil not_due / no_op / partial / day_changed (bukan kegagalan)", async () => {
    const { POST } = await import("./route");
    for (const kind of ["not_due", "no_op", "partial", "day_changed"] as const) {
      serviceMock.run.mockResolvedValueOnce({
        ...processedSummary,
        kind,
        processed: 0,
      });
      const response = await POST(cronRequest({ secret: "test-cron-secret" }));
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.success).toBe(true);
      expect(body.kind).toBe(kind);
    }
  });

  it("503 bila job gagal; error di-log sekali tanpa detail error mentah di respons", async () => {
    serviceMock.run.mockRejectedValueOnce(new Error("db exploded with secrets"));
    const { POST } = await import("./route");
    const response = await POST(cronRequest({ secret: "test-cron-secret" }));

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error).toBe("Packing reminders unavailable");
    expect(JSON.stringify(body)).not.toContain("db exploded");
    expect(logs.errors).toHaveLength(1);
  });
});
