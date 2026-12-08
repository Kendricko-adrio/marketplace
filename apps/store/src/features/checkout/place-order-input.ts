import { z } from "zod";

export const selectedIdsSchema = z.array(z.string().min(1).max(128))
  .min(1, "Select at least one item to checkout").max(50)
  .refine((ids) => new Set(ids).size === ids.length, "Duplicate selected cart item IDs");

export const reviewFields = {
  requestKey: z.string().uuid().transform((key) => key.toLowerCase()).optional(),
  reviewToken: z.string().min(1).max(2048).optional(),
  /**
   * Persetujuan penggantian/invalidation (ticket 08): selalu menunjuk candidate
   * fingerprint review token, bukan boolean bebas. Hanya persetujuan yang
   * ditandai token yang diperiksa; flag tambahan tidak memberi izin apa pun.
   */
  acknowledgements: z
    .strictObject({
      promoIncrease: z
        .strictObject({ candidateFingerprint: z.string().regex(/^[a-f0-9]{64}$/) })
        .optional(),
      continueWithoutPromo: z
        .strictObject({ candidateFingerprint: z.string().regex(/^[a-f0-9]{64}$/) })
        .optional(),
    })
    .optional(),
  // Satu slot promo: tanpa promo, satu Coupon publik, atau satu Manual Promo
  // Code (ticket 09). Promo delivery dimiliki ticket 11.
  promoSelection: z
    .discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("none") }),
      z.strictObject({
        kind: z.literal("public"),
        offerId: z.string().min(1).max(128),
      }),
      z.strictObject({
        kind: z.literal("manual"),
        code: z.string().min(1).max(128),
      }),
    ])
    .optional(),
};

export const placeOrderSchema = z.object({
  ...reviewFields,
  phone: z
    .string()
    .min(8, "Phone number is required")
    .max(20, "Phone number is too long"),
  email: z.string().email("Valid email is required"),
  pickupDate: z.string(), // YYYY-MM-DD
  pickupTime: z.string(), // HH:mm
  // Cart item ids the customer chose to checkout in this order.
  selectedItemIds: selectedIdsSchema,
}).strict();

// Ticket 04 — the delivery approval body. ONLY an approval: every money
// field is re-derived server-side (fresh quote) and compared; `pickupDate`/
// `pickupTime` are deliberately absent from a delivery submission.
// The destination is ALWAYS a stored address book row (`addressId`). An inline
// `newAddress` payload is rejected by the strict schema: checkout may not create
// or edit address rows through place-order.
export const REPRICE_REQUIRED_MESSAGE =
  "Ongkir telah berubah. Periksa kembali rincian pesanan sebelum melanjutkan.";

export const deliveryPlaceOrderBase = z
  .object({
    ...reviewFields,
    itemIds: selectedIdsSchema,
    contactPhone: z
      .string()
      .min(8, "Phone number is required")
      .max(20, "Phone number is too long"),
    contactEmail: z.string().email("Valid email is required"),
    fulfillmentMethod: z.literal("delivery"),
    courierId: z.number().int(),
    serviceId: z.number().int(),
    approvedPricing: z.record(z.string(), z.union([z.string(), z.number()])),
    originFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  });
export const deliveryPlaceOrderSchema = deliveryPlaceOrderBase
  .extend({ addressId: z.string().min(1).max(128) })
  .strict();

export type DeliveryPlaceOrderData = z.infer<typeof deliveryPlaceOrderSchema>;

export const multiBranchPlaceOrderItemSchema = z
  .strictObject({
    branchId: z.string().min(1).max(128),
    selectedItemIds: selectedIdsSchema,
    fulfillmentMethod: z.enum(["pickup", "delivery"]),
    pickupDate: z.string().optional(),
    pickupTime: z.string().optional(),
    courierId: z.number().int().positive().optional(),
    serviceId: z.number().int().positive().optional(),
  })
  .refine(
    (b) =>
      b.fulfillmentMethod !== "pickup" ||
      (typeof b.pickupDate === "string" &&
        b.pickupDate.length > 0 &&
        typeof b.pickupTime === "string" &&
        b.pickupTime.length > 0),
    { message: "Pickup branch requires pickupDate and pickupTime" }
  )
  .refine(
    (b) =>
      b.fulfillmentMethod !== "delivery" ||
      (typeof b.courierId === "number" && typeof b.serviceId === "number"),
    { message: "Delivery branch requires courierId and serviceId" }
  );

export const multiBranchPlaceOrderSchema = z
  .strictObject({
    ...reviewFields,
    phone: z
      .string()
      .min(8, "Phone number is required")
      .max(20, "Phone number is too long"),
    email: z.string().email("Valid email is required"),
    addressId: z.string().min(1).max(128).optional(),
    branches: z.array(multiBranchPlaceOrderItemSchema).min(1).max(20),
  })
  .refine(
    (value) => {
      const branchIds = value.branches.map((b) => b.branchId);
      if (new Set(branchIds).size !== branchIds.length) return false;
      const allItemIds = value.branches.flatMap((b) => b.selectedItemIds);
      return allItemIds.length <= 50 && new Set(allItemIds).size === allItemIds.length;
    },
    { message: "Duplicate branchId or selectedItemIds across branches" }
  )
  .refine(
    (value) =>
      !value.branches.some((b) => b.fulfillmentMethod === "delivery") ||
      Boolean(value.addressId),
    { message: "Delivery branch requires addressId", path: ["addressId"] }
  );

export type MultiBranchPlaceOrderData = z.infer<typeof multiBranchPlaceOrderSchema>;

export type PlaceOrderData =
  | z.infer<typeof placeOrderSchema>
  | DeliveryPlaceOrderData
  | MultiBranchPlaceOrderData;

export function isMultiBranchPlaceOrderData(
  data: PlaceOrderData
): data is MultiBranchPlaceOrderData {
  return "branches" in data && Array.isArray(data.branches);
}

export function parsePlaceOrderBody(body: unknown, fulfillmentMethod: unknown) {
  if (body && typeof body === "object" && "branches" in body) {
    return multiBranchPlaceOrderSchema.safeParse(body);
  }
  return fulfillmentMethod === "delivery"
    ? deliveryPlaceOrderSchema.safeParse(body)
    : placeOrderSchema.safeParse(body);
}

export function extractPlaceOrderFields(data: PlaceOrderData, isDelivery: boolean) {
  const deliveryBody = isDelivery ? (data as DeliveryPlaceOrderData) : null;
  const phone = isDelivery ? deliveryBody!.contactPhone : (data as { phone: string }).phone;
  const email = isDelivery ? deliveryBody!.contactEmail : (data as { email: string }).email;
  const selectedItemIds = isDelivery ? deliveryBody!.itemIds : (data as { selectedItemIds: string[] }).selectedItemIds;
  const pickupDate = isDelivery ? null : (data as { pickupDate: string }).pickupDate;
  const pickupTime = isDelivery ? null : (data as { pickupTime: string }).pickupTime;
  return { phone, email, selectedItemIds, pickupDate, pickupTime, deliveryBody };
}
