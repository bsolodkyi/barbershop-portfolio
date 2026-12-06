import { describe, expect, it } from "vitest";
import { publicBookingContact, publicPhoneInputDigits } from "./contact";

describe("public booking contact", () => {
  it.each([
    "067 123-45-67",
    "+38 (067) 123 45 67",
    "380671234567",
    "671234567",
  ])("normalizes %s", (phone) => {
    expect(publicBookingContact.parse({ name: "Олена", phone }).phone).toBe(
      "+380671234567",
    );
  });

  it.each(["", "067 123", "+3806712345678", "067abc1234567", "+12025550100"])(
    "rejects incomplete or invalid number %j",
    (phone) => {
      expect(
        publicBookingContact.safeParse({ name: "Олена", phone }).success,
      ).toBe(false);
    },
  );

  it.each(["06712345678", "380671234567555"])(
    "explains why %j is too long",
    (phone) => {
      const result = publicBookingContact.shape.phone.safeParse(phone);
      expect(result.error?.issues[0]?.message).toContain("забагато цифр");
    },
  );
});

describe("public booking phone mask", () => {
  it.each([
    ["", ""],
    ["9", "9"],
    ["067 123-45-67", "671234567"],
    ["+38 (067) 123 45 67", "671234567"],
    ["380671234567", "671234567"],
    ["+3806712345678", undefined],
    ["+12025550100", undefined],
  ])("keeps only the editable digits from %j", (input, expected) => {
    expect(publicPhoneInputDigits(input)).toBe(expected);
  });
});
