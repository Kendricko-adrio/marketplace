import { describe, expect, it } from "vitest";
import {
  getPackingWindow,
  PACKING_REMINDER_RUN_HOUR_WIB,
} from "./packing-window";

// Semua waktu acuan dibangun dari literal UTC independen. Fungsi yang diuji
// murni memakai offset tetap +07:00 (Asia/Jakarta tanpa DST), sehingga hasilnya
// tidak bergantung pada timezone host maupun jam sistem — nilai harapan di bawah
// dihitung manual dari definisi WIB, bukan dari fungsi yang sama (anti
// tautologi).

describe("getPackingWindow", () => {
  it("menghitung batas eksklusif 00.00 WIB dan jendela 08.00 WIB pada hari pemeriksaan (AC1)", () => {
    // 2026-12-14T01:00:00Z = 14 Des 2026 pukul 08.00 WIB tepat.
    const window = getPackingWindow(new Date("2026-12-14T01:00:00.000Z"));
    expect(window.dayKey).toBe("2026-12-14");
    // 00.00 WIB tanggal 14 = 13 Des pukul 17.00 UTC.
    expect(window.before.toISOString()).toBe("2026-12-13T17:00:00.000Z");
    expect(window.runDue).toBe(true);
  });

  it("belum boleh berjalan sebelum 08.00 WIB pada hari WIB berjalan (AC1)", () => {
    // 2026-12-14T00:59:59.999Z = 07:59:59.999 WIB → jendela belum terbuka.
    const beforeEight = getPackingWindow(new Date("2026-12-14T00:59:59.999Z"));
    expect(beforeEight.dayKey).toBe("2026-12-14");
    expect(beforeEight.runDue).toBe(false);

    // 2026-12-14T20:00:00Z = 15 Des pukul 03.00 WIB → hari WIB sudah berganti
    // dan jendela 08.00 hari 15 juga belum terbuka.
    const earlyMorningNextDay = getPackingWindow(
      new Date("2026-12-14T20:00:00.000Z")
    );
    expect(earlyMorningNextDay.dayKey).toBe("2026-12-15");
    expect(earlyMorningNextDay.before.toISOString()).toBe(
      "2026-12-14T17:00:00.000Z"
    );
    expect(earlyMorningNextDay.runDue).toBe(false);
  });

  it("pesanan dibuat 23.59 WIB kemarin masuk; tepat 00.00 WIB hari ini tidak (AC1)", () => {
    const window = getPackingWindow(new Date("2026-12-14T01:00:00.000Z"));
    // 23:59:59.999 WIB tanggal 13 Des = 16:59:59.999 UTC → sebelum batas.
    expect(
      new Date("2026-12-13T16:59:59.999Z").getTime()
    ).toBeLessThan(window.before.getTime());
    // Tepat 00.00 WIB tanggal 14 Des = 17:00 UTC → di luar batas (eksklusif).
    expect(
      new Date("2026-12-13T17:00:00.000Z").getTime()
    ).toBeGreaterThanOrEqual(window.before.getTime());
  });

  it("menangani pergantian bulan dan pergantian tahun WIB", () => {
    // 2026-11-30T17:30:00Z = 1 Des 2026 pukul 00.30 WIB.
    const monthRollover = getPackingWindow(new Date("2026-11-30T17:30:00.000Z"));
    expect(monthRollover.dayKey).toBe("2026-12-01");
    expect(monthRollover.before.toISOString()).toBe("2026-11-30T17:00:00.000Z");
    expect(monthRollover.runDue).toBe(false);

    // 2026-12-31T17:30:00Z = 1 Jan 2027 pukul 00.30 WIB.
    const yearRollover = getPackingWindow(new Date("2026-12-31T17:30:00.000Z"));
    expect(yearRollover.dayKey).toBe("2027-01-01");
    expect(yearRollover.before.toISOString()).toBe("2026-12-31T17:00:00.000Z");
    expect(yearRollover.runDue).toBe(false);
  });

  it("konstan jam pemeriksaan 08 WIB dan instant ekuivalen menghasilkan window sama", () => {
    expect(PACKING_REMINDER_RUN_HOUR_WIB).toBe(8);

    const fromEpochParts = getPackingWindow(
      new Date(Date.UTC(2026, 11, 14, 1, 0, 0))
    );
    const fromIsoString = getPackingWindow(new Date("2026-12-14T01:00:00.000Z"));
    expect(fromEpochParts).toEqual(fromIsoString);
  });
});
