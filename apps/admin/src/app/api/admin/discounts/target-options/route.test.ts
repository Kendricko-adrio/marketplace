import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const guardMock = vi.fn();
const listDiscountTargetsMock = vi.fn();

vi.mock("@/lib/rbac/guard", () => ({
  guard: (...args: unknown[]) => guardMock(...args),
}));

vi.mock("@/features/discounts/list-discount-targets-service", () => ({
  listDiscountTargets: (...args: unknown[]) => listDiscountTargetsMock(...args),
}));

import { GET } from "./route";
import { DiscountAdministrationError } from "@/lib/discounts-administration";

describe("GET /api/admin/discounts/target-options", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("mengembalikan 401 ketika tidak ada sesi admin", async () => {
    guardMock.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const response = await GET(
      new NextRequest("http://localhost:3001/api/admin/discounts/target-options?kind=brands")
    );
    expect(response.status).toBe(401);
    expect(guardMock).toHaveBeenCalledWith("discounts", "edit");
    expect(listDiscountTargetsMock).not.toHaveBeenCalled();
  });

  it("mengembalikan 403 ketika admin tidak punya izin edit diskon", async () => {
    guardMock.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    });

    const response = await GET(
      new NextRequest("http://localhost:3001/api/admin/discounts/target-options?kind=products")
    );
    expect(response.status).toBe(403);
    expect(listDiscountTargetsMock).not.toHaveBeenCalled();
  });

  it.each([
    "kind=categories",
    "kind=brands&brandId=brand-1",
    "kind=products&page=abc",
    "kind=products&limit=0",
    "kind=products&limit=101",
  ])("mengembalikan 400 untuk parameter tidak valid (%s)", async (qs) => {
    guardMock.mockResolvedValueOnce({
      ok: true,
      ctx: { user: { id: "admin-1" } },
    });
    listDiscountTargetsMock.mockRejectedValueOnce(
      new DiscountAdministrationError(400, "INPUT_INVALID", "Parameter tidak valid")
    );

    const response = await GET(
      new NextRequest(`http://localhost:3001/api/admin/discounts/target-options?${qs}`)
    );
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("mengembalikan 200 dengan hasil picker dan Cache-Control no-store", async () => {
    guardMock.mockResolvedValueOnce({
      ok: true,
      ctx: { user: { id: "admin-1" } },
    });
    listDiscountTargetsMock.mockResolvedValueOnce({
      kind: "products",
      items: [
        {
          id: "prod-1",
          name: "Adidas Ultraboost",
          brandId: "brand-adidas",
          brandName: "Adidas",
          matchedSkus: ["AD-UB-42"],
        },
      ],
      pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 },
    });

    const response = await GET(
      new NextRequest(
        "http://localhost:3001/api/admin/discounts/target-options?kind=products&search=AD-UB&brandId=brand-adidas&page=1&limit=20"
      )
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(listDiscountTargetsMock).toHaveBeenCalledWith({
      kind: "products",
      search: "AD-UB",
      brandId: "brand-adidas",
      page: 1,
      limit: 20,
    });
    const body = await response.json();
    expect(body).toEqual({
      success: true,
      data: {
        kind: "products",
        items: [
          {
            id: "prod-1",
            name: "Adidas Ultraboost",
            brandId: "brand-adidas",
            brandName: "Adidas",
            matchedSkus: ["AD-UB-42"],
          },
        ],
        pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 },
      },
    });
  });
});
